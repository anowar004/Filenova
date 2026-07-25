use regex::Regex;

pub struct MagickParser {
    percent_re: Regex,
}

impl MagickParser {
    pub fn new() -> Self {
        Self {
            percent_re: Regex::new(r"(\d+)%").unwrap(),
        }
    }

    pub fn parse_line(&self, line: &str) -> Option<f64> {
        if let Some(caps) = self.percent_re.captures(line) {
            if let Ok(pct) = caps[1].parse::<f64>() {
                return Some(pct.clamp(0.0, 100.0));
            }
        }
        None
    }
}
