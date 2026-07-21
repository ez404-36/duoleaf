fn main() {
    // `tauri_build::build()` эмиттирует `cargo:rerun-if-changed` только для
    // `tauri.conf.json` и путей ресурсов — файлы иконок (`icons/`) встраиваются
    // в бинарь через `generate_context!()`, но Cargo не знает, что от них
    // зависит сборка, и не пересобирает бинарь при их изменении (иконка
    // окна/трея остаётся старой, пока не тронешь исходники вручную).
    println!("cargo:rerun-if-changed=icons");
    println!("cargo:rerun-if-changed=app-icon.svg");
    tauri_build::build()
}
