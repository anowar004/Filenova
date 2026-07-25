// Pandoc does not emit granular progress output. Progress is approximated
// in the execution pipeline (e.g. started -> 10%, converting -> 50%, completed -> 100%).
#[allow(dead_code)]
pub fn parse_progress(_line: &str) -> Option<f64> {
    None
}
