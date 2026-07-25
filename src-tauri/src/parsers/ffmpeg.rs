use regex::Regex;

pub struct FfmpegParser {
    duration_re: Regex,
    progress_re: Regex,
    speed_re: Regex,
    total_seconds: Option<f64>,
}

impl FfmpegParser {
    pub fn new() -> Self {
        Self {
            duration_re: Regex::new(r"Duration:\s*(\d+):(\d+):(\d+)\.(\d+)").unwrap(),
            progress_re: Regex::new(r"time=\s*(\d+):(\d+):(\d+)\.(\d+)").unwrap(),
            speed_re: Regex::new(r"speed=\s*(\S+)").unwrap(),
            total_seconds: None,
        }
    }

    pub fn parse_line(&mut self, line: &str) -> (Option<f64>, Option<String>, Option<String>) {
        if self.total_seconds.is_none() {
            if let Some(caps) = self.duration_re.captures(line) {
                let h: f64 = caps[1].parse().unwrap_or(0.0);
                let m: f64 = caps[2].parse().unwrap_or(0.0);
                let s: f64 = caps[3].parse().unwrap_or(0.0);
                let c: f64 = caps[4].parse().unwrap_or(0.0);
                self.total_seconds = Some(h * 3600.0 + m * 60.0 + s + c / 100.0);
            }
        }

        let mut progress = None;
        let mut speed = None;
        let mut eta = None;

        if let Some(caps) = self.progress_re.captures(line) {
            let h: f64 = caps[1].parse().unwrap_or(0.0);
            let m: f64 = caps[2].parse().unwrap_or(0.0);
            let s: f64 = caps[3].parse().unwrap_or(0.0);
            let c: f64 = caps[4].parse().unwrap_or(0.0);
            let current_seconds = h * 3600.0 + m * 60.0 + s + c / 100.0;

            if let Some(total) = self.total_seconds {
                if total > 0.0 {
                    let pct = (current_seconds / total) * 100.0;
                    progress = Some(pct.clamp(0.0, 100.0));
                }
            }
        }

        if let Some(caps) = self.speed_re.captures(line) {
            speed = Some(caps[1].to_string());
        }

        if let (Some(pct), Some(ref spd_str), Some(total)) = (progress, &speed, self.total_seconds) {
            if pct > 0.0 && pct < 100.0 {
                let spd_val: f64 = spd_str.trim_end_matches('x').parse().unwrap_or(1.0);
                if spd_val > 0.0 {
                    let remaining_pct = 100.0 - pct;
                    let remaining_seconds = (total * (remaining_pct / 100.0)) / spd_val;
                    if remaining_seconds >= 0.0 {
                        let eta_h = (remaining_seconds / 3600.0) as i32;
                        let eta_m = ((remaining_seconds % 3600.0) / 60.0) as i32;
                        let eta_s = (remaining_seconds % 60.0) as i32;
                        eta = Some(format!("{:02}:{:02}:{:02}", eta_h, eta_m, eta_s));
                    }
                }
            }
        }

        (progress, speed, eta)
    }
}
