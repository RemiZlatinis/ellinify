use std::fmt;

use ellinify_core::error::CoreError;
use serde::{Deserialize, Serialize};

use crate::messages_el::{error_message, error_retryable};

/// Error DTO serialized to the frontend (`{ code, message, detail, retryable }`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiError {
    pub code: String,
    pub message: String,
    pub detail: Option<String>,
    pub retryable: bool,
}

impl ApiError {
    pub fn new(code: impl Into<String>, detail: Option<String>) -> Self {
        let code = code.into();
        let message = error_message(&code).to_string();
        let retryable = error_retryable(&code);
        Self {
            code,
            message,
            detail: detail.filter(|value| !value.is_empty()),
            retryable,
        }
    }

    pub fn from_core(error: CoreError) -> Self {
        let code = error.code().to_string();
        let detail = error.detail().to_string();
        Self::new(code, Some(detail))
    }

    pub fn from_io(context: impl fmt::Display, error: impl fmt::Display) -> Self {
        Self::new("IO_ERROR", Some(format!("{context}: {error}")))
    }

    pub fn internal(detail: impl Into<String>) -> Self {
        Self::new("INTERNAL_ERROR", Some(detail.into()))
    }

    pub fn with_message(
        code: impl Into<String>,
        message: impl Into<String>,
        detail: Option<String>,
        retryable: bool,
    ) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            detail: detail.filter(|value| !value.is_empty()),
            retryable,
        }
    }
}

impl From<CoreError> for ApiError {
    fn from(value: CoreError) -> Self {
        Self::from_core(value)
    }
}

impl fmt::Display for ApiError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match &self.detail {
            Some(detail) if !detail.is_empty() => {
                write!(formatter, "{}: {} ({detail})", self.code, self.message)
            }
            _ => write!(formatter, "{}: {}", self.code, self.message),
        }
    }
}

impl std::error::Error for ApiError {}
