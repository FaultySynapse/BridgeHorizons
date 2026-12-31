//! Keeps a crash of the simulation from ending the search. It is one of the things to find.

use std::cell::Cell;
use std::panic::{AssertUnwindSafe, catch_unwind, set_hook, take_hook};

thread_local! {
    static GUARDED: Cell<bool> = const { Cell::new(false) };
}

/// Does the work, or gives `None` if it panics.
pub fn guarded<T>(work: impl FnOnce() -> T) -> Option<T> {
    GUARDED.set(true);
    let answer = catch_unwind(AssertUnwindSafe(work));
    GUARDED.set(false);
    answer.ok()
}

/// Stops guarded work from printing its panics. Others still do.
pub fn hide_guarded_panics() {
    let usual = take_hook();
    set_hook(Box::new(move |panic| {
        if !GUARDED.get() {
            usual(panic);
        }
    }));
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_panic_becomes_none() {
        assert_eq!(super::guarded(|| 1), Some(1));
        let nothing: [i32; 0] = [];
        assert_eq!(super::guarded(|| nothing[nothing.len()]), None);
    }
}
