use std::collections::BTreeSet;

use ellinify_api::errors::ApiError;
use ellinify_api::messages_el;
use ellinify_core::error::ERROR_CODES;

#[test]
fn api_error_message_catalog_matches_core_codes_exactly() {
    let core_codes = ERROR_CODES.iter().copied().collect::<BTreeSet<_>>();
    let api_codes = messages_el::ERROR_CODES
        .iter()
        .copied()
        .collect::<BTreeSet<_>>();

    assert_eq!(
        core_codes.len(),
        ERROR_CODES.len(),
        "core error code list contains duplicates"
    );
    assert_eq!(
        api_codes.len(),
        messages_el::ERROR_CODES.len(),
        "API error code list contains duplicates"
    );
    assert_eq!(api_codes, core_codes, "API and core error codes drifted");

    let internal_message = messages_el::error_message("INTERNAL_ERROR");
    for code in ERROR_CODES {
        let api_error = ApiError::new(*code, None);
        assert_eq!(api_error.code, *code);
        assert!(
            !api_error.message.trim().is_empty(),
            "{code} has no message"
        );
        assert!(
            api_error
                .message
                .chars()
                .any(|character| ('\u{0370}'..='\u{03FF}').contains(&character)),
            "{code} has no Greek message: {}",
            api_error.message
        );
        if *code != "INTERNAL_ERROR" {
            assert_ne!(
                api_error.message, internal_message,
                "{code} fell through to the generic internal-error message"
            );
        }
    }
}
