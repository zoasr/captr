//! Screen/window capture and image cropping/encoding.
//!
//! Selection `Rect`s are physical pixels of the primary-monitor screenshot.
//! `capture_primary_monitor` PNG-encodes base64 + stores `DynamicImage`.
//! `capture_window_region` captures the app window under a selection; XCap excludes
//! this process's own windows. `frame_signature`/`is_blank_signature` implement
//! live-frame skipping. Keep app overlay math and worker crop logic in sync.

pub mod image;
pub mod screen;
pub mod window;

pub use image::{encode_crop, encode_image, frame_signature, is_blank_signature};
pub use screen::capture_primary_monitor;
pub use window::capture_window_region;
