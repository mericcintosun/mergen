// The network charges a call for its whole first memory, and rustc's default stack is 1 MiB.
// The proof checker is the deepest code here. In a contract that does nothing else, its own
// sample proofs pass with a stack of 32 KiB, and not with one of 24.
fn main() {
    if std::env::var("CARGO_CFG_TARGET_FAMILY").as_deref() == Ok("wasm") {
        println!("cargo:rustc-link-arg-cdylib=-zstack-size=131072");
    }
}
