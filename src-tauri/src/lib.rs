//! The desktop app: Keel's desktop shell and sync (crate `keel`) with Discipline's names.

/// Discipline's names for Keel: literal, as on users' devices and on the wire (never change them:
/// a typo loses a portable copy's data, or the discovery by and pairing with PCs on older builds)
pub const KEEL: keel::Config = keel::Config {
    desktop: keel::desktop::Config { portable_dir: "Discipline-data" },
    sync: keel::sync::Config {
        default_port: 47680,
        code_prefix: "DS1",
        channel_label: "discipline",
        service_type: "_discipline._tcp.local.",
        mdns_host_prefix: "discipline-",
        tls_name: "discipline",
        pair_hash_prefix: "discipline-pair-v2",
        thread_name: "discipline-sync",
    },
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // (Keel's builder registers the single instance, the dialog plugin, sync's state, the commands
    // and the window: don't add them again, and don't start from a builder of our own)
    keel::desktop::builder(&KEEL).run(tauri::generate_context!()).expect("error while running the Discipline desktop app");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keel_config_is_unchanged() {
        assert_eq!(KEEL, keel::known::DISCIPLINE);
    }
}
