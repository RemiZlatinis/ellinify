use std::fs;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::Duration;

use ellinify_core::payload::{acquire_payload, acquire_payload_with_timeouts};
use ellinify_core::testkit::{build_payload_spec, fixture_payload_files_som, write_payload_zip};
use ellinify_core::types::PayloadSpec;
use tempfile::tempdir;
use tiny_http::{Response, Server};
use url::Url;

struct TestServer {
    addr: SocketAddr,
    hits: Arc<AtomicUsize>,
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

impl TestServer {
    fn start<F>(handler: F) -> Self
    where
        F: Fn(tiny_http::Request) + Send + 'static,
    {
        let server = Server::http("127.0.0.1:0").expect("start test server");
        let addr = server
            .server_addr()
            .to_ip()
            .expect("test server has IP address");
        let hits = Arc::new(AtomicUsize::new(0));
        let stop = Arc::new(AtomicBool::new(false));
        let thread_hits = Arc::clone(&hits);
        let thread_stop = Arc::clone(&stop);
        let handle = thread::spawn(move || {
            while !thread_stop.load(Ordering::SeqCst) {
                match server.recv_timeout(Duration::from_millis(20)) {
                    Ok(Some(request)) => {
                        thread_hits.fetch_add(1, Ordering::SeqCst);
                        handler(request);
                    }
                    Ok(None) => {}
                    Err(_) => break,
                }
            }
        });
        Self {
            addr,
            hits,
            stop,
            handle: Some(handle),
        }
    }

    fn url(&self, path: &str) -> String {
        format!("http://{}{}", self.addr, path)
    }

    fn hits(&self) -> usize {
        self.hits.load(Ordering::SeqCst)
    }
}

impl Drop for TestServer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

fn sample_payload(dir: &Path, url: &str) -> (Vec<u8>, PayloadSpec) {
    let files = fixture_payload_files_som();
    let zip_path = write_payload_zip(dir.join("fixture-payload.zip"), &files);
    let body = fs::read(&zip_path).expect("read fixture zip");
    let spec = build_payload_spec(url, &zip_path, &files);
    (body, spec)
}

fn assert_progress_events(events: &[(u64, u64)], total: u64) {
    assert!(!events.is_empty(), "expected progress events");
    let mut previous = 0u64;
    for &(downloaded, expected) in events {
        assert_eq!(expected, total, "unexpected total in {events:?}");
        assert!(downloaded <= total, "progress exceeded total: {events:?}");
        assert!(
            downloaded >= previous,
            "progress moved backwards: {events:?}"
        );
        previous = downloaded;
    }
    assert_eq!(
        events.last().copied(),
        Some((total, total)),
        "progress must finish at total bytes: {events:?}"
    );
}

fn assert_empty_dir(dir: &Path) {
    let entries: Vec<PathBuf> = match fs::read_dir(dir) {
        Ok(reader) => reader
            .map(|entry| entry.expect("read dir entry").path())
            .collect(),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Vec::new(),
        Err(error) => panic!("failed to read {}: {error}", dir.display()),
    };
    assert!(
        entries.is_empty(),
        "expected {} to be empty, found {entries:?}",
        dir.display()
    );
}

#[test]
fn http_download_succeeds_reports_progress_and_reuses_cache() {
    let workdir = tempdir().expect("tempdir");
    let holder = Arc::new(std::sync::Mutex::new(Vec::<u8>::new()));
    let body_slot = Arc::clone(&holder);
    let server = TestServer::start(move |request| {
        let body = body_slot.lock().expect("lock body").clone();
        let _ = request.respond(Response::from_data(body));
    });

    let (body, spec) = sample_payload(workdir.path(), &server.url("/payload.zip"));
    *holder.lock().expect("lock body") = body.clone();
    let cache_dir = workdir.path().join("cache");

    let mut events = Vec::new();
    let first_path = acquire_payload(&spec, &cache_dir, &mut |downloaded, total| {
        events.push((downloaded, total));
    })
    .expect("first acquire succeeds");

    assert_eq!(server.hits(), 1);
    assert_eq!(
        first_path,
        cache_dir
            .join("downloads")
            .join(format!("{}.zip", spec.sha256))
    );
    assert_eq!(fs::read(&first_path).expect("read cached zip"), body);
    assert_progress_events(&events, spec.size);
    assert_empty_dir(&cache_dir.join("tmp"));

    let mut cached_events = Vec::new();
    let second_path = acquire_payload(&spec, &cache_dir, &mut |downloaded, total| {
        cached_events.push((downloaded, total));
    })
    .expect("second acquire succeeds");
    assert_eq!(second_path, first_path);
    assert_eq!(server.hits(), 1, "cache hit must not hit the server");
    assert_progress_events(&cached_events, spec.size);
    assert_eq!(cached_events, vec![(spec.size, spec.size)]);
    assert_empty_dir(&cache_dir.join("tmp"));
}

#[test]
fn http_404_fails_with_download_failed_and_cleans_temp() {
    let workdir = tempdir().expect("tempdir");
    let server = TestServer::start(|request| {
        let _ = request.respond(Response::from_string("missing").with_status_code(404u16));
    });
    let (_, spec) = sample_payload(workdir.path(), &server.url("/payload.zip"));
    let cache_dir = workdir.path().join("cache");

    let error = acquire_payload(&spec, &cache_dir, &mut |_, _| {}).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_DOWNLOAD_FAILED");
    assert!(error.detail().contains("404"), "detail: {}", error.detail());
    assert_eq!(server.hits(), 1);
    assert!(!cache_dir
        .join("downloads")
        .join(format!("{}.zip", spec.sha256))
        .exists());
    assert_empty_dir(&cache_dir.join("tmp"));
}

#[test]
fn http_oversized_body_is_rejected() {
    let workdir = tempdir().expect("tempdir");
    let server = TestServer::start(|request| {
        let _ = request.respond(Response::from_string("unused"));
    });
    let (body, spec) = sample_payload(workdir.path(), &server.url("/payload.zip"));
    drop(server);

    let mut oversized = body.clone();
    oversized.extend_from_slice(b"extra bytes beyond expected size");
    let oversized_server = TestServer::start(move |request| {
        let _ = request.respond(Response::from_data(oversized.clone()));
    });
    let mut spec = spec;
    spec.url = oversized_server.url("/payload.zip");
    let cache_dir = workdir.path().join("cache");

    let error = acquire_payload(&spec, &cache_dir, &mut |_, _| {}).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_HASH_MISMATCH");
    assert_eq!(oversized_server.hits(), 1);
    assert!(!cache_dir
        .join("downloads")
        .join(format!("{}.zip", spec.sha256))
        .exists());
    assert_empty_dir(&cache_dir.join("tmp"));
}

#[test]
fn http_truncated_body_is_rejected() {
    let workdir = tempdir().expect("tempdir");
    let files = fixture_payload_files_som();
    let zip_path = write_payload_zip(workdir.path().join("fixture.zip"), &files);
    let body = fs::read(&zip_path).expect("read fixture zip");
    let mut spec = build_payload_spec("placeholder", &zip_path, &files);

    let listener = TcpListener::bind("127.0.0.1:0").expect("bind raw server");
    let addr = listener.local_addr().expect("raw server addr");
    let truncated_body = body[..body.len() / 2].to_vec();
    let full_len = body.len();
    let handle = thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let mut request_buffer = [0u8; 4096];
            let _ = stream.read(&mut request_buffer);
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {full_len}\r\nConnection: close\r\n\r\n"
            );
            let _ = stream.write_all(header.as_bytes());
            let _ = stream.write_all(&truncated_body);
            let _ = stream.flush();
        }
    });
    spec.url = format!("http://{addr}/payload.zip");
    let cache_dir = workdir.path().join("cache");

    let error = acquire_payload(&spec, &cache_dir, &mut |_, _| {}).unwrap_err();
    assert!(
        matches!(
            error.code(),
            "PAYLOAD_DOWNLOAD_FAILED" | "PAYLOAD_HASH_MISMATCH"
        ),
        "unexpected code {} detail {}",
        error.code(),
        error.detail()
    );
    handle.join().expect("raw server thread");
    assert!(!cache_dir
        .join("downloads")
        .join(format!("{}.zip", spec.sha256))
        .exists());
    assert_empty_dir(&cache_dir.join("tmp"));
}

#[test]
fn http_hash_mismatch_is_rejected() {
    let workdir = tempdir().expect("tempdir");
    let server = TestServer::start(|request| {
        let _ = request.respond(Response::from_string("unused"));
    });
    let (body, spec) = sample_payload(workdir.path(), &server.url("/payload.zip"));
    drop(server);

    let mut tampered = body;
    let last = tampered.last_mut().expect("non-empty zip");
    *last ^= 0xff;
    let tampered_server = TestServer::start(move |request| {
        let _ = request.respond(Response::from_data(tampered.clone()));
    });
    let mut spec = spec;
    spec.url = tampered_server.url("/payload.zip");
    let cache_dir = workdir.path().join("cache");

    let error = acquire_payload(&spec, &cache_dir, &mut |_, _| {}).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_HASH_MISMATCH");
    assert!(
        error.detail().contains("sha256"),
        "detail: {}",
        error.detail()
    );
    assert!(!cache_dir
        .join("downloads")
        .join(format!("{}.zip", spec.sha256))
        .exists());
    assert_empty_dir(&cache_dir.join("tmp"));
}

#[test]
fn corrupt_cache_entry_is_replaced_by_fresh_download() {
    let workdir = tempdir().expect("tempdir");
    let body_holder = Arc::new(std::sync::Mutex::new(Vec::<u8>::new()));
    let body_slot = Arc::clone(&body_holder);
    let server = TestServer::start(move |request| {
        let body = body_slot.lock().expect("lock body").clone();
        let _ = request.respond(Response::from_data(body));
    });

    let (body, spec) = sample_payload(workdir.path(), &server.url("/payload.zip"));
    *body_holder.lock().expect("lock body") = body.clone();
    let cache_dir = workdir.path().join("cache");
    let cached_path = cache_dir
        .join("downloads")
        .join(format!("{}.zip", spec.sha256));
    fs::create_dir_all(cached_path.parent().expect("cache parent")).expect("create cache dir");
    fs::write(&cached_path, vec![0u8; body.len()]).expect("write corrupt cache");

    let mut events = Vec::new();
    let path = acquire_payload(&spec, &cache_dir, &mut |downloaded, total| {
        events.push((downloaded, total));
    })
    .expect("redownload succeeds");

    assert_eq!(server.hits(), 1);
    assert_eq!(path, cached_path);
    assert_eq!(fs::read(&path).expect("read cache"), body);
    assert_progress_events(&events, spec.size);
    assert!(events.iter().any(|&(downloaded, _)| downloaded == 0));
    assert_empty_dir(&cache_dir.join("tmp"));
}

#[test]
fn http_timeout_fails_and_cleans_temp() {
    let workdir = tempdir().expect("tempdir");
    let server = TestServer::start(|request| {
        thread::sleep(Duration::from_millis(400));
        let _ = request.respond(Response::from_string("late"));
    });
    let (_, spec) = sample_payload(workdir.path(), &server.url("/payload.zip"));
    let cache_dir = workdir.path().join("cache");

    let error = acquire_payload_with_timeouts(
        &spec,
        &cache_dir,
        &mut |_, _| {},
        Duration::from_millis(100),
        Duration::from_millis(150),
    )
    .unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_DOWNLOAD_FAILED");
    assert!(!cache_dir
        .join("downloads")
        .join(format!("{}.zip", spec.sha256))
        .exists());
    assert_empty_dir(&cache_dir.join("tmp"));
}

#[test]
fn file_url_downloads_and_missing_file_fails() {
    let workdir = tempdir().expect("tempdir");
    let files = fixture_payload_files_som();
    let zip_path = write_payload_zip(workdir.path().join("fixture.zip"), &files);
    let body = fs::read(&zip_path).expect("read fixture zip");
    let file_url = Url::from_file_path(&zip_path)
        .expect("file url")
        .to_string();
    let spec = build_payload_spec(file_url, &zip_path, &files);
    let cache_dir = workdir.path().join("cache");

    let mut events = Vec::new();
    let cached_path = acquire_payload(&spec, &cache_dir, &mut |downloaded, total| {
        events.push((downloaded, total));
    })
    .expect("file payload acquire succeeds");
    assert_eq!(
        cached_path,
        cache_dir
            .join("downloads")
            .join(format!("{}.zip", spec.sha256))
    );
    assert_eq!(fs::read(&cached_path).expect("read cached file"), body);
    assert_progress_events(&events, spec.size);
    assert_empty_dir(&cache_dir.join("tmp"));

    let missing = workdir.path().join("missing.zip");
    let missing_url = Url::from_file_path(&missing)
        .expect("missing file url")
        .to_string();
    let mut missing_spec = spec.clone();
    missing_spec.url = missing_url;
    let missing_cache = workdir.path().join("missing-cache");
    let error = acquire_payload(&missing_spec, &missing_cache, &mut |_, _| {}).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_DOWNLOAD_FAILED");
    assert!(!missing_cache
        .join("downloads")
        .join(format!("{}.zip", missing_spec.sha256))
        .exists());
    assert_empty_dir(&missing_cache.join("tmp"));
}

#[test]
fn unsupported_scheme_and_invalid_sha_are_rejected() {
    let workdir = tempdir().expect("tempdir");
    let files = fixture_payload_files_som();
    let zip_path = write_payload_zip(workdir.path().join("fixture.zip"), &files);
    let mut spec = build_payload_spec("ftp://example.invalid/payload.zip", &zip_path, &files);
    let cache_dir = workdir.path().join("cache");

    let error = acquire_payload(&spec, &cache_dir, &mut |_, _| {}).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_DOWNLOAD_FAILED");
    assert!(!cache_dir
        .join("downloads")
        .join(format!("{}.zip", spec.sha256))
        .exists());
    assert_empty_dir(&cache_dir.join("tmp"));

    spec.sha256 = "../evil".to_string();
    let invalid_sha_cache = workdir.path().join("invalid-sha-cache");
    let error = acquire_payload(&spec, &invalid_sha_cache, &mut |_, _| {}).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_HASH_MISMATCH");
    assert!(!invalid_sha_cache.exists());
    assert!(!workdir.path().join("evil.zip").exists());
}
