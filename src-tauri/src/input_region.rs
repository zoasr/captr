//! Wayland input-region control for captr's transparent overlay. Linux-only:
//! `lib.rs` declares this module under `#[cfg(target_os = "linux")]`, and all callers
//! go through the platform-neutral wrappers in `window.rs`.
//!
//! Tauri/tao implements `set_ignore_cursor_events` with GTK3 X11 input shapes, which
//! Wayland ignores. On Wayland we instead set an empty `wl_surface` input region on
//! our own surface — a core Wayland protocol operation — so clicks fall through to
//! the window underneath while the overlay stays visible. The wrappers skip these
//! calls entirely on X11 and on other platforms.

use std::ffi::c_void;
use tauri::WebviewWindow;
use wayland_client::{
    Connection, Dispatch, Proxy, QueueHandle,
    backend::{Backend, ObjectId},
    protocol::{wl_compositor::WlCompositor, wl_registry, wl_surface::WlSurface},
};

extern "C" {
    fn gdk_wayland_display_get_wl_display(display: *mut c_void) -> *mut c_void;
    fn gdk_wayland_window_get_wl_surface(window: *mut c_void) -> *mut c_void;
}

#[derive(Default)]
struct Globals {
    compositor: Option<WlCompositor>,
}

impl Dispatch<wl_registry::WlRegistry, ()> for Globals {
    fn event(
        state: &mut Globals,
        registry: &wl_registry::WlRegistry,
        event: wl_registry::Event,
        _: &(),
        _: &Connection,
        qh: &QueueHandle<Globals>,
    ) {
        if let wl_registry::Event::Global {
            name,
            interface,
            version,
        } = event
        {
            if interface == "wl_compositor" {
                state.compositor = Some(
                    registry.bind::<WlCompositor, _, _>(name, version.min(4), qh, ()),
                );
            }
        }
    }
}

impl Dispatch<WlCompositor, ()> for Globals {
    fn event(
        _: &mut Globals,
        _: &WlCompositor,
        _: <WlCompositor as Proxy>::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Globals>,
    ) {
    }
}

impl Dispatch<wayland_client::protocol::wl_region::WlRegion, ()> for Globals {
    fn event(
        _: &mut Globals,
        _: &wayland_client::protocol::wl_region::WlRegion,
        _: <wayland_client::protocol::wl_region::WlRegion as Proxy>::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Globals>,
    ) {
    }
}

/// Set the overlay's input region: `empty` makes it fully click-through.
pub fn set_overlay_input_region(overlay: &WebviewWindow, empty: bool) -> Result<(), String> {
    use gtk::glib::translate::ToGlibPtr;
    use gtk::prelude::*;

    let window = overlay
        .gtk_window()
        .map_err(|e| format!("GTK window unavailable: {e}"))?;
    let gdk_window = window.window().ok_or("GTK window is not realized")?;
    let display = gtk::gdk::Display::default().ok_or("No GDK display")?;

    let display_raw: *mut gtk::gdk::ffi::GdkDisplay = display.to_glib_none().0;
    let window_raw: *mut gtk::gdk::ffi::GdkWindow = gdk_window.to_glib_none().0;
    let (display_ptr, surface_ptr) = unsafe {
        (
            gdk_wayland_display_get_wl_display(display_raw.cast()),
            gdk_wayland_window_get_wl_surface(window_raw.cast()),
        )
    };
    if display_ptr.is_null() || surface_ptr.is_null() {
        return Err("Not a Wayland surface".to_owned());
    }

    let backend = unsafe { Backend::from_foreign_display(display_ptr.cast()) };
    let connection = Connection::from_backend(backend);
    let mut queue = connection.new_event_queue::<Globals>();
    let qh = queue.handle();
    let _registry = connection.display().get_registry(&qh, ());
    let mut globals = Globals::default();
    queue.roundtrip(&mut globals).map_err(|e| e.to_string())?;
    let compositor = globals
        .compositor
        .ok_or("Wayland compositor is unavailable")?;

    let surface_id = unsafe { ObjectId::from_ptr(WlSurface::interface(), surface_ptr.cast()) }
        .map_err(|error| format!("Invalid overlay surface: {error}"))?;
    let surface = WlSurface::from_id(&connection, surface_id)
        .map_err(|error| format!("Overlay surface is unavailable: {error}"))?;
    if empty {
        let region = compositor.create_region(&qh, ());
        surface.set_input_region(Some(&region));
    } else {
        surface.set_input_region(None);
    }
    surface.commit();
    connection.flush().map_err(|e| e.to_string())?;
    Ok(())
}

/// Best-effort: log to stderr and carry on. X11 keeps tao's normal behaviour.
pub fn apply_click_through(overlay: &WebviewWindow) {
    if let Err(error) = set_overlay_input_region(overlay, true) {
        eprintln!("[overlay] click-through unavailable: {error}");
    }
}

/// GTK can reapply its own input region after a map/resize; reapply shortly after
/// live starts as well as immediately.
pub fn schedule_click_through(overlay: &WebviewWindow) {
    for delay in [80u64, 400u64] {
        let window = overlay.clone();
        gtk::glib::timeout_add_local_once(std::time::Duration::from_millis(delay), move || {
            apply_click_through(&window);
        });
    }
}

/// Restore full input for the selection phase.
pub fn restore_input(overlay: &WebviewWindow) {
    if let Err(error) = set_overlay_input_region(overlay, false) {
        eprintln!("[overlay] restoring input failed: {error}");
    }
}
