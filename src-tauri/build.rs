fn main() {
    if let Ok(output) = std::process::Command::new("rustc").arg("--version").output() {
        if let Ok(version_str) = String::from_utf8(output.stdout) {
            let ver = version_str.trim().replace("rustc ", "");
            println!("cargo:rustc-env=RUSTC_VERSION={}", ver);
        }
    }
    tauri_build::build();
}
