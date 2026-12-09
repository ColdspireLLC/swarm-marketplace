//! Work split across threads (wasi-threads, as Swarm runs them): helpers
//! that take a job's parts as the caller does. A job starts as many as it
//! can use, up to the limit its worker set (set_helpers, HELPERS at most),
//! of the threads the plugin has left (a few drawing workers share them);
//! a helper that waits IDLE with nothing to do, or is past the limit,
//! ends, leaving its thread to whichever worker draws next. Where none
//! starts (the plugin has none left, or Node runs the tools), the caller
//! does all of it. On a busy machine a job takes fewer helpers (SEATS), as
//! its helpers are seen to keep up.

use std::ops::Range;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

/// The most helpers beside the caller.
const HELPERS: usize = 7;
/// How long a helper waits for a job before it ends.
const IDLE: Duration = Duration::from_millis(500);
/// How long after a thread didn't start none is tried again.
const BACKOFF: Duration = Duration::from_millis(50);
/// How long a thread done with its part looks for what's next before it
/// sleeps: a picture's draws come a few dozen microseconds apart, and a
/// thread asleep wakes through a call out of the module (wasi-threads'
/// waits are the host's) that takes as long as a small job.
const SPIN: Duration = Duration::from_micros(300);
/// The jobs posted, as STATE has it: what a spinning helper looks at.
static POSTED_N: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// How many helpers a job takes, as the machine lets them work: on a busy
/// one the system stops a helper mid-part, and the job waits out its
/// timeslice. Each job tells how long its caller, done with its own
/// parts, waited on the helpers' (each); a long wait halves this, a short
/// one gives a helper back. Busy, threads don't look for their next job
/// before sleeping either: the looking takes what the machine is short of.
static SEATS: AtomicUsize = AtomicUsize::new(HELPERS);
static BUSY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// How long callers waited on helpers lately, of their jobs' time, in thousandths.
static WAITED: AtomicUsize = AtomicUsize::new(0);
/// Jobs drawn on the caller alone since a helper was last tried, busy.
static ALONE: AtomicUsize = AtomicUsize::new(0);

/// Whether f holds within SPIN, looking all the while (not at all where the machine is busy).
fn spin_until(f: impl Fn() -> bool) -> bool {
    if BUSY.load(Ordering::Relaxed) {
        return f();
    }
    let t = Instant::now();
    let mut i = 0u32;
    loop {
        if f() {
            return true;
        }
        i = i.wrapping_add(1);
        if i % 256 == 0 && t.elapsed() >= SPIN {
            return false;
        }
        std::hint::spin_loop();
    }
}

struct Job {
    // Called for each part below parts; each waits until every one has
    // returned before what it points at goes.
    f: *const (dyn Fn(usize) + Sync),
    parts: usize,
    next: AtomicUsize,
    left: AtomicUsize,
    /// The helpers it takes yet.
    seats: AtomicUsize,
    done: Mutex<bool>,
    ended: Condvar,
}

// Its f is called only while each waits for it.
unsafe impl Send for Job {}
unsafe impl Sync for Job {}

impl Job {
    /// Takes parts until none are left; the last to finish says so.
    fn work(&self) {
        loop {
            let i = self.next.fetch_add(1, Ordering::Relaxed);
            if i >= self.parts {
                return;
            }
            unsafe { (*self.f)(i) };
            if self.left.fetch_sub(1, Ordering::AcqRel) == 1 {
                *self.done.lock().unwrap() = true;
                self.ended.notify_all();
            }
        }
    }
}

/// The job posted last (its number and it), the helpers there are, and
/// the most there may be (set_helpers).
struct State {
    posted: u64,
    job: Option<Arc<Job>>,
    helpers: usize,
    limit: usize,
    failed: Option<Instant>,
}

static STATE: Mutex<State> = Mutex::new(State { posted: 0, job: None, helpers: 0, limit: HELPERS, failed: None });
static POSTED: Condvar = Condvar::new();

/// At most n helpers from now (HELPERS at most): those past it end as
/// they're done, giving their threads back to the plugin's other modules.
/// A drawing worker sets it before each picture, by what the picture is
/// for: one the user waits on takes all, one made ahead few.
pub fn set_helpers(n: usize) {
    STATE.lock().unwrap().limit = n.min(HELPERS);
    POSTED.notify_all();
}

/// A helper, which has seen the jobs up to seen.
fn helper(mut seen: u64) {
    loop {
        // The next job, looked for a moment before sleeping on it.
        spin_until(|| POSTED_N.load(Ordering::Acquire) != seen);
        let job = {
            let mut g = STATE.lock().unwrap();
            loop {
                let idle = if g.posted == seen {
                    let (next, wait) = POSTED.wait_timeout(g, IDLE).unwrap();
                    g = next;
                    wait.timed_out() && g.posted == seen
                } else {
                    false
                };
                if idle || g.helpers > g.limit {
                    g.helpers -= 1;
                    drop(g);
                    crate::alloc::flush();
                    return;
                }
                if g.posted != seen {
                    break;
                }
            }
            seen = g.posted;
            g.job.clone()
        };
        if let Some(j) = job.filter(|j| j.seats.fetch_update(Ordering::AcqRel, Ordering::Acquire, |n| n.checked_sub(1)).is_ok()) {
            j.work();
        }
    }
}

/// f(i) for each i below parts, on the threads there are, returning once
/// every one has.
pub fn each(parts: usize, f: &(dyn Fn(usize) + Sync)) {
    if parts <= 1 {
        for i in 0..parts {
            f(i);
        }
        return;
    }
    // Only while this waits for it.
    let f: *const (dyn Fn(usize) + Sync) = unsafe { std::mem::transmute(f) };
    let t0 = Instant::now();
    let seats = (parts - 1).min(SEATS.load(Ordering::Relaxed));
    let job = Arc::new(Job { f, parts, next: AtomicUsize::new(0), left: AtomicUsize::new(parts), seats: AtomicUsize::new(0), done: Mutex::new(false), ended: Condvar::new() });
    let seats = {
        let mut g = STATE.lock().unwrap();
        let seats = seats.min(g.limit);
        job.seats.store(seats, Ordering::Relaxed);
        g.posted += 1;
        g.job = Some(job.clone());
        POSTED_N.store(g.posted, Ordering::Release);
        // Helpers for it: those there are, and more as it can use.
        let (want, seen) = (seats, g.posted - 1);
        if g.helpers < want && g.failed.is_none_or(|t| t.elapsed() >= BACKOFF) {
            while g.helpers < want {
                if std::thread::Builder::new().stack_size(256 << 10).spawn(move || helper(seen)).is_err() {
                    g.failed = Some(Instant::now());
                    break;
                }
                g.helpers += 1;
            }
        }
        seats
    };
    if seats > 0 {
        POSTED.notify_all();
    }
    job.work();
    let t1 = Instant::now();
    // The helpers' last parts, looked for a moment before sleeping on them.
    spin_until(|| job.left.load(Ordering::Acquire) == 0);
    let mut done = job.done.lock().unwrap();
    while !*done {
        done = job.ended.wait(done).unwrap();
    }
    drop(done);
    // How the helpers kept up (where the job has parts enough, four a thread, that an uneven one tells little): SEATS.
    let all = t0.elapsed();
    if all >= Duration::from_micros(50) {
        if seats == 0 {
            // One tried again now and then, to see the machine's freed.
            if BUSY.load(Ordering::Relaxed) && ALONE.fetch_add(1, Ordering::Relaxed) % 8 == 7 {
                SEATS.store(1, Ordering::Relaxed);
            }
        } else if parts >= 4 * (seats + 1) {
            // Averaged over the last several jobs (thousandths), a helper at a time either way: one stall isn't a busy machine.
            let waited = ((Instant::now() - t1).as_secs_f64() / all.as_secs_f64() * 1000.0) as usize;
            let avg = (WAITED.load(Ordering::Relaxed) * 3 + waited) / 4;
            WAITED.store(avg, Ordering::Relaxed);
            let now = SEATS.load(Ordering::Relaxed);
            if avg > 300 && now > 0 {
                SEATS.store(now - 1, Ordering::Relaxed);
            } else if avg < 120 && now < HELPERS {
                SEATS.store(now + 1, Ordering::Relaxed);
            }
            BUSY.store(SEATS.load(Ordering::Relaxed) < HELPERS / 2, Ordering::Relaxed);
        }
    }
    let mut g = STATE.lock().unwrap();
    if g.job.as_ref().is_some_and(|j| Arc::ptr_eq(j, &job)) {
        g.job = None;
    }
}

/// f for bands of rows 0..n, each starting at a multiple of align: many
/// more bands than threads, so the rows that take longest hold the
/// others up little.
pub fn rows(n: usize, align: usize, f: &(dyn Fn(Range<usize>) + Sync)) {
    let align = align.max(1);
    let parts = (n / (align * 4)).clamp(1, 64);
    let band = n.div_ceil(parts).div_ceil(align) * align;
    each(n.div_ceil(band.max(1)), &|i| f(i * band..((i + 1) * band).min(n)));
}

/// A buffer bands of rows write into at once, each its own rows.
#[derive(Clone, Copy)]
pub struct Out<T>(*mut T, usize);

unsafe impl<T> Send for Out<T> {}
unsafe impl<T> Sync for Out<T> {}

impl<T> Out<T> {
    pub fn new(b: &mut [T]) -> Self {
        Out(b.as_mut_ptr(), b.len())
    }

    /// The len items from at. Safe while no other thread has them.
    #[inline(always)]
    #[allow(clippy::mut_from_ref)]
    pub unsafe fn slice(&self, at: usize, len: usize) -> &mut [T] {
        debug_assert!(at + len <= self.1);
        std::slice::from_raw_parts_mut(self.0.add(at), len)
    }

    /// The item at i. Safe while no other thread has it.
    #[inline(always)]
    #[allow(clippy::mut_from_ref)]
    pub unsafe fn at(&self, i: usize) -> &mut T {
        debug_assert!(i < self.1);
        &mut *self.0.add(i)
    }
}
