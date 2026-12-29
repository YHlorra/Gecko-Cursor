fn main() {
    #[cfg(windows)]
    {
        if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
            return;
        }
        println!("cargo:rerun-if-changed=brand/GeckoCursor.ico");
        winresource::WindowsResource::new()
            .set_icon("brand/GeckoCursor.ico")
            .set("FileDescription", "Gecko Cursor")
            .set("ProductName", "Gecko Cursor")
            .compile()
            .expect("embed Gecko Cursor icon");
    }
}
