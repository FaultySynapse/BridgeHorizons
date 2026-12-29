//! An element that may turn and move any distance, as long as it stretches only a little.
//!
//! Strain is measured against the shape before loading (Green's strain), so turning causes none.
//! Stress is in axes that turn with the material (the second Piola-Kirchhoff stress).

use crate::element::{gauss_3x3, gradients, shape};
use crate::{IsotropicElastic, Section, Strain, Stress, Vec2};

/// Entries in the upper triangle of a 16 × 16 matrix.
pub(crate) const ENTRIES: usize = 136;

/// One value per movement of an element's nodes, x and y alternating.
pub(crate) type Nodal = [Vec2; 8];

/// What an integration point needs to know about the element before loading.
#[derive(Debug, Clone, Copy)]
struct Point {
    gradients: Nodal,
    volume: f64,
}

#[derive(Debug, Clone)]
pub(crate) struct LargeElement {
    points: [Point; 9],
    material: IsotropicElastic,
    /// Consistent mass between each pair of nodes, the same along both axes.
    pub mass: [[f64; 8]; 8],
    /// The square root of its area.
    pub size: f64,
}

/// Strain at each integration point.
pub(crate) type Strains = [Strain; 9];

pub(crate) const NO_STRAINS: Strains = [Strain {
    xx: 0.0,
    yy: 0.0,
    gamma_xy: 0.0,
}; 9];

/// Internal friction: stress in proportion to how fast the material is being strained.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Friction<'a> {
    /// Friction stress is the elastic stress for this many seconds' worth of strain rate.
    pub time: f64,
    /// The strain rate is `rate` times the strain now, plus `past`.
    pub rate: f64,
    pub past: &'a Strains,
}

impl LargeElement {
    pub fn new(nodes: &Nodal, section: &Section, density: f64) -> Self {
        let mut mass = [[0.0; 8]; 8];
        let mut area = 0.0;
        let mut points = gauss_3x3().map(|(at, weight)| {
            let (gradients, det) = gradients(nodes, at);
            let volume = weight * det * section.thickness;
            area += weight * det;
            let n = shape(at);
            for (row, a) in mass.iter_mut().zip(n) {
                for (m, b) in row.iter_mut().zip(n) {
                    *m += density * volume * a * b;
                }
            }
            Point { gradients, volume }
        });
        let points = std::array::from_fn(|_| points.next().expect("nine points"));
        Self {
            points,
            material: section.material,
            mass,
            size: area.sqrt(),
        }
    }

    pub fn strains(&self, moved: &Nodal) -> Strains {
        self.points
            .map(|p| green_strain(deformation(&p.gradients, moved)))
    }

    /// The force each node needs to hold the element in this shape.
    pub fn force(&self, moved: &Nodal, friction: Friction) -> Nodal {
        let mut force = [[0.0; 2]; 8];
        for (p, past) in self.points.iter().zip(friction.past) {
            let f = deformation(&p.gradients, moved);
            let s = self.stress(green_strain(f), friction, past);
            for (force, g) in force.iter_mut().zip(&p.gradients) {
                let pull = [
                    (s.xx * g[0] + s.xy * g[1]) * p.volume,
                    (s.xy * g[0] + s.yy * g[1]) * p.volume,
                ];
                for (force, row) in force.iter_mut().zip(f) {
                    *force += row[0] * pull[0] + row[1] * pull[1];
                }
            }
        }
        force
    }

    /// How [`LargeElement::force`] changes with each movement: the upper triangle by columns.
    ///
    /// Material that is being pushed on helps itself to buckle. `only_stiffening` leaves that
    /// out, which keeps the result positive.
    pub fn stiffness(
        &self,
        moved: &Nodal,
        friction: Friction,
        only_stiffening: bool,
    ) -> [f64; ENTRIES] {
        let mut k = [0.0; ENTRIES];
        let gain = 1.0 + friction.time * friction.rate;
        for (p, past) in self.points.iter().zip(friction.past) {
            let f = deformation(&p.gradients, moved);
            let mut s = self.stress(green_strain(f), friction, past);
            if only_stiffening {
                s = tensile_part(s);
            }
            // Strain caused by moving each node along each axis, and the stress that goes with it.
            let strain = p.gradients.map(|[gx, gy]| {
                [0, 1].map(|axis| Strain {
                    xx: f[axis][0] * gx,
                    yy: f[axis][1] * gy,
                    gamma_xy: f[axis][0] * gy + f[axis][1] * gx,
                })
            });
            let scale = gain * p.volume;
            let mut at = 0;
            for b in 0..8 {
                let [gx, gy] = p.gradients[b];
                let along = [
                    (s.xx * gx + s.xy * gy) * p.volume,
                    (s.xy * gx + s.yy * gy) * p.volume,
                ];
                let stress = strain[b].map(|e| self.material.stress(e));
                for (axis_b, stress) in stress.iter().enumerate() {
                    for a in 0..=b {
                        let [gx, gy] = p.gradients[a];
                        let geometric = gx * along[0] + gy * along[1];
                        let axes = if a == b { axis_b + 1 } else { 2 };
                        for (axis_a, e) in strain[a][..axes].iter().enumerate() {
                            let material =
                                e.xx * stress.xx + e.yy * stress.yy + e.gamma_xy * stress.xy;
                            k[at] += scale * material;
                            if axis_a == axis_b {
                                k[at] += geometric;
                            }
                            at += 1;
                        }
                    }
                }
            }
        }
        k
    }

    fn stress(&self, now: Strain, friction: Friction, past: &Strain) -> Stress {
        let gain = 1.0 + friction.time * friction.rate;
        self.material.stress(Strain {
            xx: gain * now.xx + friction.time * past.xx,
            yy: gain * now.yy + friction.time * past.yy,
            gamma_xy: gain * now.gamma_xy + friction.time * past.gamma_xy,
        })
    }
}

/// How the material around a point is stretched and turned: new position by old position.
fn deformation(gradients: &Nodal, moved: &Nodal) -> [Vec2; 2] {
    let mut f = [[1.0, 0.0], [0.0, 1.0]];
    for (g, u) in gradients.iter().zip(moved) {
        for (row, u) in f.iter_mut().zip(u) {
            row[0] += u * g[0];
            row[1] += u * g[1];
        }
    }
    f
}

fn green_strain(f: [Vec2; 2]) -> Strain {
    // Written from the movement, so that small strains are not lost next to 1.
    let [[a, b], [c, d]] = [[f[0][0] - 1.0, f[0][1]], [f[1][0], f[1][1] - 1.0]];
    Strain {
        xx: a + 0.5 * (a * a + c * c),
        yy: d + 0.5 * (b * b + d * d),
        gamma_xy: b + c + a * b + c * d,
    }
}

/// Strain at a local position, from nodes that may have moved a long way.
pub(crate) fn strain_at(nodes: &Nodal, moved: &Nodal, at: Vec2) -> Strain {
    green_strain(deformation(&gradients(nodes, at).0, moved))
}

/// The stress with any push taken out, keeping the pull.
fn tensile_part(s: Stress) -> Stress {
    let (mean, half_gap) = ((s.xx + s.yy) / 2.0, ((s.xx - s.yy) / 2.0).hypot(s.xy));
    let (high, low) = (mean + half_gap, mean - half_gap);
    if low >= 0.0 {
        return s;
    }
    if high <= 0.0 {
        return Stress {
            xx: 0.0,
            yy: 0.0,
            xy: 0.0,
        };
    }
    // One direction pulls and the other pushes, so `half_gap` is not zero.
    let share = high / (2.0 * half_gap);
    Stress {
        xx: share * (s.xx - low),
        yy: share * (s.yy - low),
        xy: share * s.xy,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NODES: Nodal = [
        [0.0, 0.0],
        [2.0, 0.1],
        [2.1, 1.2],
        [-0.1, 1.0],
        [1.0, -0.05],
        [2.1, 0.6],
        [1.0, 1.2],
        [0.0, 0.5],
    ];

    fn element() -> LargeElement {
        let section = Section {
            material: IsotropicElastic::new(1000.0, 0.3).unwrap(),
            thickness: 0.5,
        };
        LargeElement::new(&NODES, &section, 3.0)
    }

    const STILL: Friction = Friction {
        time: 0.0,
        rate: 0.0,
        past: &NO_STRAINS,
    };

    /// Turned by 2 radians, moved away, and bent a little.
    fn moved(bend: f64) -> Nodal {
        let (s, c) = 2f64.sin_cos();
        std::array::from_fn(|i| {
            let [x, y] = NODES[i];
            let y = y + bend * x * x;
            [
                c * x - s * y + 30.0 - NODES[i][0],
                s * x + c * y - NODES[i][1],
            ]
        })
    }

    #[test]
    fn turning_needs_no_force() {
        for force in element().force(&moved(0.0), STILL).as_flattened() {
            assert!(force.abs() < 1e-10, "{force}");
        }
    }

    #[test]
    fn stiffness_is_the_slope_of_force() {
        let element = element();
        let past = element.strains(&moved(0.02)).map(|e| Strain {
            xx: -3.0 * e.xx,
            yy: -3.0 * e.yy,
            gamma_xy: -3.0 * e.gamma_xy,
        });
        let friction = Friction {
            time: 0.1,
            rate: 3.0,
            past: &past,
        };
        let at = moved(0.05);
        let k = element.stiffness(&at, friction, false);
        let h = 1e-6;
        let mut entry = 0;
        for q in 0..16 {
            let nudged = |by: f64| {
                let mut u = at;
                u[q / 2][q % 2] += by;
                element.force(&u, friction)
            };
            let (low, high) = (nudged(-h), nudged(h));
            for p in 0..=q {
                let slope = (high[p / 2][p % 2] - low[p / 2][p % 2]) / (2.0 * h);
                assert!((k[entry] - slope).abs() < 1e-4, "{} {slope}", k[entry]);
                entry += 1;
            }
        }
        assert_eq!(entry, ENTRIES);
    }

    #[test]
    fn mass_adds_up_to_density_times_volume() {
        let element = element();
        let volume: f64 = element.points.iter().map(|p| p.volume).sum();
        let mass: f64 = element.mass.as_flattened().iter().sum();
        assert!((mass - 3.0 * volume).abs() < 1e-12);
    }

    #[test]
    fn tensile_part_keeps_only_the_pull() {
        // Pure shear is an equal pull and push at 45°.
        let s = tensile_part(Stress {
            xx: 0.0,
            yy: 0.0,
            xy: 2.0,
        });
        for part in [s.xx, s.yy, s.xy] {
            assert!((part - 1.0).abs() < 1e-12);
        }
    }
}
