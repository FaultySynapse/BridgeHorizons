//! Reads scenarios as JSON from standard input, and prints what they can be built for.
//! `npm run optimize` in `app/` gives it those of the game.

use std::io::Read;
use std::time::Instant;

use bh_model::Structure;
use bh_optimize::{Brief, Effort, Finds, hide_guarded_panics, search};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
struct Order {
    briefs: Vec<Brief>,
    looks: usize,
    seed: u64,
}

/// A design to look at, as the game saves it.
#[derive(Serialize)]
struct Find<'a> {
    scenario: &'a str,
    aim: &'a str,
    cost: f64,
    structure: &'a Structure,
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut text = String::new();
    std::io::stdin().read_to_string(&mut text)?;
    let order: Order = serde_json::from_str(&text)?;
    hide_guarded_panics();
    for brief in &order.briefs {
        let began = Instant::now();
        let effort = Effort {
            looks: order.looks,
            seed: order.seed,
        };
        let finds = search(brief, effort, &mut |line| {
            eprintln!(
                "{:>5.0} s  {}: {line}",
                began.elapsed().as_secs_f64(),
                brief.name
            )
        });
        eprintln!("{}", table(brief, &finds, began.elapsed().as_secs_f64()));
        for (aim, tried) in &finds.best {
            if let Some(tried) = tried {
                let find = Find {
                    scenario: &brief.id,
                    aim: &aim.name,
                    cost: tried.cost.round(),
                    structure: &tried.structure,
                };
                println!("{}", serde_json::to_string(&find)?);
            }
        }
        for structure in &finds.crashed {
            eprintln!("CRASHED: {}", serde_json::to_string(structure)?);
        }
    }
    Ok(())
}

fn table(brief: &Brief, finds: &Finds, seconds: f64) -> String {
    let mut lines = vec![format!(
        "\n{} ({} tests in {seconds:.0} s)",
        brief.name, finds.tests
    )];
    let mut row = |name: &str, cost: Option<f64>, note: String| {
        let cost = cost.map_or("none found".to_owned(), |cost| format!("${cost:.0}"));
        lines.push(format!("  {name:<28}{cost:>12}  {note}"));
    };
    row(
        "Plain beam",
        finds.beam.as_ref().map(|t| t.cost),
        String::new(),
    );
    for (aim, tried) in &finds.best {
        let note = tried.as_ref().map_or(String::new(), |t| {
            let cracks = if t.cracked { ", cracks" } else { "" };
            let lets_go = if t.let_go { ", a joint gives way" } else { "" };
            format!("{} members{cracks}{lets_go}", t.structure.members.len())
        });
        row(&aim.name, tried.as_ref().map(|t| t.cost), note);
    }
    let least = finds.best[0].1.as_ref().map(|t| t.cost);
    let targets = brief
        .cost_targets()
        .into_iter()
        .map(|cost| ("Cost target", cost));
    for (name, cost) in brief
        .budget()
        .map(|cost| ("Budget", cost))
        .into_iter()
        .chain(targets)
    {
        let note = least.map_or(String::new(), |least| {
            format!("{:.2} times the least found", cost / least)
        });
        row(name, Some(cost), note);
    }
    lines.join("\n")
}
