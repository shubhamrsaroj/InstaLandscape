#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::PathBuf;
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    platform::windows::WindowExtWindows,
    window::{Fullscreen, Icon, WindowBuilder},
};
use windows_sys::Win32::{
    Foundation::BOOL,
    Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_USE_IMMERSIVE_DARK_MODE},
};
use wry::{WebContext, WebViewBuilder};

const INJECT_CSS: &str = include_str!("inject/instagram_landscape.css");
const INJECT_JS_TEMPLATE: &str = include_str!("inject/instagram_landscape.js");
const ICON_RGBA: &[u8] = include_bytes!("../assets/icon_64.rgba");

#[derive(Debug)]
enum UserEvent {
    SetFullscreen(bool),
    SetTopmost(bool),
}

fn build_init_script() -> String {
    let escaped_css = INJECT_CSS
        .replace('\\', "\\\\")
        .replace('`', "\\`")
        .replace("${", "\\${");
    INJECT_JS_TEMPLATE.replace("__IL_CSS_PLACEHOLDER__", &escaped_css)
}

fn get_user_data_dir() -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    let dir = base.join("InstaLandscape").join("WebView2");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

fn enable_dark_titlebar(hwnd: isize) {
    let dark: BOOL = 1;
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd as _,
            DWMWA_USE_IMMERSIVE_DARK_MODE as u32,
            &dark as *const BOOL as *const _,
            std::mem::size_of::<BOOL>() as u32,
        );
    }
}

fn is_allowed_in_app_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    lower.starts_with("https://www.instagram.com")
        || lower.starts_with("https://instagram.com")
        || lower.starts_with("https://l.instagram.com")
        || lower.starts_with("https://www.facebook.com")
        || lower.starts_with("https://m.facebook.com")
        || lower.starts_with("https://accounts.google.com")
}

fn open_external_url(url: &str) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let _ = std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let window_icon = Icon::from_rgba(ICON_RGBA.to_vec(), 64, 64).ok();

    let window = WindowBuilder::new()
        .with_title("InstaLandscape — Instagram Desktop")
        .with_window_icon(window_icon)
        .with_inner_size(LogicalSize::new(1360.0, 860.0))
        .with_min_inner_size(LogicalSize::new(640.0, 520.0))
        .build(&event_loop)?;

    enable_dark_titlebar(window.hwnd());

    let mut web_context = WebContext::new(Some(get_user_data_dir()));
    let init_script = build_init_script();

    let _webview = WebViewBuilder::with_web_context(&mut web_context)
        .with_url("https://www.instagram.com/")
        .with_initialization_script(&init_script)
        .with_background_color((12, 16, 20, 255))
        .with_ipc_handler(move |req| {
            let body = req.body();
            if body.contains("set_fullscreen") {
                let enable = body.contains("true");
                let _ = proxy.send_event(UserEvent::SetFullscreen(enable));
            } else if body.contains("set_topmost") {
                let enable = body.contains("true");
                let _ = proxy.send_event(UserEvent::SetTopmost(enable));
            }
        })
        .with_new_window_req_handler(|url: String| {
            if is_allowed_in_app_url(&url) {
                true
            } else {
                open_external_url(&url);
                false
            }
        })
        .build(&window)?;

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;

        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                *control_flow = ControlFlow::Exit;
            }
            Event::UserEvent(UserEvent::SetFullscreen(enable)) => {
                if enable {
                    window.set_fullscreen(Some(Fullscreen::Borderless(None)));
                } else {
                    window.set_fullscreen(None);
                }
            }
            Event::UserEvent(UserEvent::SetTopmost(enable)) => {
                window.set_always_on_top(enable);
            }
            _ => {}
        }
    });
}
