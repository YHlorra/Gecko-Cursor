fn main() {
    // Bundle the same sources Vite imports, directly into Cargo's output directory.
    // No generated JS is committed and no runtime dependency is downloaded.
    println!("cargo:rerun-if-changed=../src/gecko");
    println!("cargo:rerun-if-changed=../src/desktop");
    println!("cargo:rerun-if-env-changed=BUN");
    let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap()).join("gecko.js");
    let bun = std::env::var_os("BUN").unwrap_or_else(|| "bun".into());
    let status = std::process::Command::new(bun)
        .args([
            "build",
            "../src/desktop/entry.ts",
            "--target=browser",
            "--format=iife",
            "--minify",
            "--outfile",
        ])
        .arg(out)
        .status()
        .expect("Install Bun to bundle the shared Gecko Cursor runtime");
    assert!(
        status.success(),
        "failed to bundle the shared Gecko Cursor runtime"
    );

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
