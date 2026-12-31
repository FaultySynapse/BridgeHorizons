use bh_model::{Achievement, Challenge, MaterialId, PassRule, Site};
use serde::Deserialize;

/// A scenario, with how the game lets a player draw in it.
#[derive(Debug, Clone, Deserialize)]
pub struct Brief {
    pub id: String,
    pub name: String,
    pub site: Site,
    pub challenge: Challenge,
    pub stocks: Vec<Stock>,
    /// Of the structure, out of the plane. In metres.
    pub width: f64,
    /// Points lie on multiples of this, in metres.
    pub grid: f64,
}

/// A material that the scenario has, and the heights that its members can have. In metres.
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Stock {
    pub material: MaterialId,
    pub usual: f64,
    pub step: f64,
    pub lowest: f64,
}

impl Stock {
    /// The nearest height that a player can choose.
    pub fn fit(&self, height: f64) -> f64 {
        ((height / self.step).round() * self.step).max(self.lowest)
    }
}

impl Brief {
    /// The budget, if there is one.
    pub fn budget(&self) -> Option<f64> {
        self.challenge.goal.iter().find_map(|rule| match rule {
            PassRule::CostsAtMost { cost } => Some(*cost),
            _ => None,
        })
    }

    /// The cost targets among the achievements, in the scenario's order.
    pub fn cost_targets(&self) -> Vec<f64> {
        (self.challenge.achievements.iter())
            .filter_map(|achievement| match achievement {
                Achievement::CostsAtMost { cost } => Some(*cost),
                _ => None,
            })
            .collect()
    }

    /// The same challenge without anything about cost, so that a test only tells what a design can do.
    pub fn without_prices(&self) -> Challenge {
        let mut challenge = self.challenge.clone();
        (challenge.goal).retain(|rule| !matches!(rule, PassRule::CostsAtMost { .. }));
        (challenge.achievements).retain(|a| !matches!(a, Achievement::CostsAtMost { .. }));
        challenge
    }

    pub fn stock(&self, material: MaterialId) -> Option<&Stock> {
        self.stocks.iter().find(|s| s.material == material)
    }
}
