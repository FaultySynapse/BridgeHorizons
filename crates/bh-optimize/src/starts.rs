//! Simple bridges of the kinds that people build, for the search to begin with.

use bh_model::{CurveType, MaterialId, Member, Placement, Point, Site, Station, Structure};

use crate::{Brief, Stock};

/// Shares of the usual height of a material that each start is tried with.
const THICKNESSES: [f64; 8] = [0.3, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0, 4.5];
/// How much of the thickness of the deck its supports have.
const SLENDER: f64 = 0.6;

/// One kind of bridge in one material, in every thickness.
#[derive(Debug, Clone)]
pub struct Start {
    pub designs: Vec<Structure>,
}

/// The gap as seen from the road.
#[derive(Debug, Clone, Copy)]
struct Gap {
    /// The edges of the two banks.
    from: Point,
    to: Point,
}

impl Gap {
    fn of(brief: &Brief) -> Self {
        let route = &brief.challenge.route;
        let edge = |at: Point, left: bool| {
            (extents(&brief.site).iter())
                .filter(|(low, high)| low.x <= at.x && at.x <= high.x)
                .map(|(low, high)| if left { high.x } else { low.x })
                .next()
                .unwrap_or(at.x)
        };
        Self {
            from: Point {
                x: edge(route.from, true),
                y: route.from.y,
            },
            to: Point {
                x: edge(route.to, false),
                y: route.to.y,
            },
        }
    }

    fn span(&self) -> f64 {
        self.to.x - self.from.x
    }

    /// A share of the way across, on the line between the edges, and this far above it.
    fn at(&self, share: f64, above: f64) -> Point {
        let on_line = self.from + (self.to - self.from) * share;
        Point {
            x: on_line.x,
            y: on_line.y + above,
        }
    }

    /// A line from bank to bank to drive on.
    fn deck(&self, pen: &Pen) -> Member {
        let [a, b] = self.banks(1.0, 0.0);
        if a.y == b.y {
            pen.line(&[a, b])
        } else {
            // Level on the banks, so that vehicles can get on it.
            pen.line(&[a, self.from, self.to, b])
        }
    }

    /// Inside the first bank and the second, this far from the edge and below the top.
    fn banks(&self, inside: f64, below: f64) -> [Point; 2] {
        let point = |x, y| Point { x, y };
        [
            point(self.from.x - inside, self.from.y - below),
            point(self.to.x + inside, self.to.y - below),
        ]
    }
}

/// The lowest and highest corner of each block of ground.
fn extents(site: &Site) -> Vec<(Point, Point)> {
    (site.anchors.iter())
        .filter_map(|anchor| Some(anchor.body.outline().ok()?.bounds()))
        .collect()
}

/// Draws on the grid, with heights that the material can have.
struct Pen<'a> {
    stock: &'a Stock,
    height: f64,
    grid: f64,
}

impl Pen<'_> {
    fn draw(&self, curve: CurveType, points: &[Point]) -> Member {
        let snap = |v: f64| (v / self.grid).round() * self.grid;
        let height = self.stock.fit(self.height);
        let mut stations: Vec<Station> = (points.iter())
            .map(|p| Station {
                position: Point {
                    x: snap(p.x),
                    y: snap(p.y),
                },
                height,
            })
            .collect();
        stations.dedup_by(|a, b| a.position == b.position);
        Member {
            material: self.stock.material,
            curve,
            stations,
            road: false,
            placement: Placement::Centred,
        }
    }

    fn line(&self, points: &[Point]) -> Member {
        self.draw(CurveType::Straight, points)
    }

    fn curve(&self, points: &[Point]) -> Member {
        self.draw(CurveType::Smooth, points)
    }
}

/// Beams from bank to bank in one material, from the thinnest on, with every thickness that a player can
/// choose up to what the thickest start has.
pub fn beams(brief: &Brief, stock: &Stock) -> Vec<Structure> {
    let gap = Gap::of(brief);
    let thickest = stock.usual * THICKNESSES[THICKNESSES.len() - 1];
    let steps = ((thickest - stock.lowest) / stock.step).round() as usize;
    (0..=steps)
        .map(|step| {
            let pen = Pen {
                stock,
                height: stock.lowest + step as f64 * stock.step,
                grid: brief.grid,
            };
            Structure::from(vec![gap.deck(&pen)])
        })
        .collect()
}

/// Every kind in every material that is allowed.
pub fn starts(brief: &Brief, allowed: impl Fn(MaterialId) -> bool) -> Vec<Start> {
    let gap = Gap::of(brief);
    let is_usable = |stock: &&Stock| allowed(stock.material);
    let cable = (brief.stocks.iter())
        .filter(is_usable)
        .find(|stock| stock.material == MaterialId::Cable);
    // A deck of cable would be a strap that the vehicle sinks into.
    let decks = (brief.stocks.iter())
        .filter(is_usable)
        .filter(|stock| stock.material != MaterialId::Cable);
    let mut starts = Vec::new();
    for stock in decks {
        let mut add = |build: &dyn Fn(&Pen, &Pen) -> Vec<Member>| {
            let designs = THICKNESSES.map(|share| {
                let pen = |share| Pen {
                    stock,
                    height: stock.usual * share,
                    grid: brief.grid,
                };
                Structure::from(build(&pen(share), &pen(share * SLENDER)))
            });
            starts.push(Start {
                designs: designs.to_vec(),
            });
        };
        let deck = |pen: &Pen| gap.deck(pen);
        // Beam.
        add(&|pen, _| vec![deck(pen)]);
        for rise in [0.03, 0.07] {
            // Arch as road.
            add(&|pen, _| {
                let [a, b] = gap.banks(1.0, 2.0);
                vec![pen.curve(&[a, gap.at(0.5, rise * gap.span()), b])]
            });
        }
        for share in [0.2, 0.33] {
            // Props.
            add(&|pen, thin| {
                let [a, b] = gap.banks(0.5, 3.0);
                vec![
                    deck(pen),
                    thin.line(&[a, gap.at(share, 0.0)]),
                    thin.line(&[b, gap.at(1.0 - share, 0.0)]),
                ]
            });
        }
        // Arch below.
        add(&|pen, thin| {
            let [a, b] = gap.banks(1.0, 3.0);
            vec![deck(thin), pen.curve(&[a, gap.at(0.5, 0.0), b])]
        });
        // Arch above.
        add(&|pen, thin| {
            let [a, b] = gap.banks(1.0, 1.0);
            let rise = 0.2 * gap.span();
            let mut members = vec![deck(thin), pen.curve(&[a, gap.at(0.5, rise), b])];
            let hangers = cable.map(|stock| Pen {
                stock,
                height: stock.usual / 2.0,
                grid: brief.grid,
            });
            for share in [0.25, 0.5, 0.75] {
                // The height of a parabola.
                let top = gap.at(share, 4.0 * share * (1.0 - share) * rise);
                members.push(
                    hangers
                        .as_ref()
                        .unwrap_or(thin)
                        .line(&[top, gap.at(share, 0.0)]),
                );
            }
            members
        });
        // Truss below.
        add(&|pen, thin| {
            let depth = -0.1 * gap.span();
            let nodes = [0.0, 0.25, 0.5, 0.75, 1.0].map(|share| gap.at(share, 0.0));
            let feet = [0.25, 0.5, 0.75].map(|share| gap.at(share, depth));
            let [a, b] = gap.banks(1.0, 1.0);
            let mut members = vec![deck(pen), pen.line(&[a, feet[0], feet[1], feet[2], b])];
            for (foot, node) in feet.iter().zip(&nodes[1..4]) {
                members.push(thin.line(&[*foot, *node]));
            }
            members
        });
        if let Some(stock) = cable {
            let cable = Pen {
                stock,
                height: stock.usual,
                grid: brief.grid,
            };
            // Cable below.
            add(&|pen, thin| {
                let foot = gap.at(0.5, -0.12 * gap.span());
                let [a, b] = gap.banks(1.0, 1.0);
                vec![
                    deck(pen),
                    cable.line(&[a, foot, b]),
                    thin.line(&[foot, gap.at(0.5, 0.0)]),
                ]
            });
            // Cable stays.
            add(&|pen, _| {
                let height = 0.25 * gap.span();
                let [a, b] = gap.banks(1.0, 2.0);
                let [c, d] = gap.banks(3.0, 1.0);
                let up = |p: Point| Point {
                    x: p.x,
                    y: p.y + height,
                };
                vec![
                    deck(pen),
                    pen.line(&[a, up(a)]),
                    pen.line(&[b, up(b)]),
                    cable.line(&[c, up(a)]),
                    cable.line(&[d, up(b)]),
                    cable.line(&[up(a), gap.at(0.35, 0.0)]),
                    cable.line(&[up(b), gap.at(0.65, 0.0)]),
                ]
            });
        }
        // Blocks in the gap to stand on.
        let between: Vec<(Point, Point)> = (extents(&brief.site).into_iter())
            .filter(|(low, high)| low.x > gap.from.x && high.x < gap.to.x)
            .collect();
        if !between.is_empty() {
            for spread in [0.0, 0.1, 0.2] {
                // Piers.
                add(&|pen, thin| {
                    let mut members = vec![deck(pen)];
                    for (low, high) in &between {
                        let foot = Point {
                            x: (low.x + high.x) / 2.0,
                            y: high.y - 1.0,
                        };
                        let share = (foot.x - gap.from.x) / gap.span();
                        members.push(thin.line(&[foot, gap.at(share - spread, 0.0)]));
                        if spread > 0.0 {
                            members.push(thin.line(&[foot, gap.at(share + spread, 0.0)]));
                        }
                    }
                    members
                });
            }
            // Arches between piers.
            add(&|pen, _| {
                let [a, b] = gap.banks(1.0, 2.0);
                let mut feet = vec![a];
                feet.extend((between.iter()).map(|(low, high)| Point {
                    x: (low.x + high.x) / 2.0,
                    y: high.y,
                }));
                feet.push(b);
                (feet.windows(2))
                    .map(|feet| {
                        let x = (feet[0].x + feet[1].x) / 2.0;
                        let top = gap.at((x - gap.from.x) / gap.span(), 0.0);
                        pen.curve(&[feet[0], top, feet[1]])
                    })
                    .collect()
            });
        }
    }
    // In a short gap, two can snap to the same points.
    let mut different: Vec<Start> = Vec::new();
    for start in starts {
        if different.iter().all(|other| other.designs != start.designs) {
            different.push(start);
        }
    }
    different
}
