//! Screen/window capture and image cropping/encoding.
//!
//! Selection `Rect`s are physical pixels of the primary-monitor screenshot.
//! `capture_primary_monitor` PNG-encodes base64 + stores `DynamicImage`.
//! Live frames come from the target window's own pixmap, so captr's overlay stays
//! visible and click-through. `frame_signature`/`is_blank_signature` implement
//! live-frame skipping. Keep app overlay math and worker crop logic in sync.

pub mod image;
pub mod screen;
pub mod track;

pub use image::{encode_crop, encode_image, frame_signature, is_blank_signature};
pub use screen::{capture_monitor_region, capture_primary_monitor};
pub use track::{TrackedRegion, calibrate_tracking, capture_tracked};
