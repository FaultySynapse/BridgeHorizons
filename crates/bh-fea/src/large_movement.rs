//! An element that may turn and move any distance, as long as it stretches only a little.
//!
//! Strain is measured against the shape before loading (Green's strain), so turning causes none.
//! Stress is in axes that turn with the material (the second Piola-Kirchhoff stress).

use crate::element::{GAUSS_3, gauss_3x3, gradients, shape};
use crate::fibres::Fibres;
use crate::shearing::Shearing;
use crate::yielding::{Lasting, Response, UNYIELDED, Yielding, elastic_tangent};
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
    /// How the material gives way, unless it is elastic up to where it breaks.
    pub yielding: Option<Yielding>,
    /// How it slides along itself, if it is ground. It has no `yielding` then.
    pub shearing: Option<Shearing>,
    /// If it has any, `material` is only the soft body that they are in.
    fibres: Option<Fibres>,
    /// What yielding has left so far. Trying out a shape does not change it.
    pub lasting: PerPoint<Lasting>,
    /// Consistent mass between each pair of nodes, the same along both axes.
    pub mass: [[f64; 8]; 8],
    /// The square root of its area.
    pub size: f64,
}

/// One value for each integration point.
pub(crate) type PerPoint<T> = [T; 9];

pub(crate) const NO_STRESS: Stress = Stress {
    xx: 0.0,
    yy: 0.0,
    xy: 0.0,
};

/// Internal friction: stress in proportion to how fast the elastic stress changes. Yielding
/// barely changes it, so friction does not hold back a part that gives way.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Friction<'a> {
    /// Friction is the change in stress over this many seconds, at its present rate.
    pub time: f64,
    /// The rate of change is `rate` times the stress now, plus `past`.
    pub rate: f64,
    pub past: &'a PerPoint<Stress>,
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
            yielding: None,
            shearing: None,
            fibres: None,
            lasting: [UNYIELDED; 9],
            mass,
            size: area.sqrt(),
        }
    }

    /// Makes it only pull, along one direction, as stiffly as its material did.
    pub fn only_pull(&mut self, along: Vec2) {
        let fibres = Fibres::new(along, self.material.youngs_modulus());
        self.material = fibres.body();
        self.fibres = Some(fibres);
    }

    /// The stress that the fibres add everywhere in the element, and how strongly it changes as they
    /// stretch.
    fn fibre_stress(&self, moved: &Nodal) -> (Stress, f64) {
        let Some(fibres) = &self.fibres else {
            return (NO_STRESS, 0.0);
        };
        let (pull, slope) = fibres.respond(self.fibre_strain(fibres, moved));
        (fibres.stress(pull), slope)
    }

    /// The stress in the fibres that friction goes by, and how strongly it changes as they stretch.
    fn rubbing(&self, moved: &Nodal) -> (Stress, f64) {
        let Some(fibres) = &self.fibres else {
            return (NO_STRESS, 0.0);
        };
        let slope = fibres.rubbing();
        (
            fibres.stress(slope * self.fibre_strain(fibres, moved)),
            slope,
        )
    }

    /// How much longer the fibres are on average, as a share.
    fn fibre_strain(&self, fibres: &Fibres, moved: &Nodal) -> f64 {
        let (mut stretched, mut volume) = (0.0, 0.0);
        for p in &self.points {
            let strain = green_strain(deformation(&p.gradients, moved));
            stretched += p.volume * fibres.stretch(strain);
            volume += p.volume;
        }
        stretched / volume
    }

    /// The stress in a shape that friction goes by, and what yielding it leaves.
    pub fn settle(&self, moved: &Nodal) -> (PerPoint<Stress>, PerPoint<Lasting>) {
        let mut stresses = [NO_STRESS; 9];
        let mut lasting = self.lasting;
        let (rubbing, _) = self.rubbing(moved);
        for (i, p) in self.points.iter().enumerate() {
            let response = self.respond(i, green_strain(deformation(&p.gradients, moved)));
            stresses[i] = response.stress.plus(rubbing);
            lasting[i] = response.lasting;
        }
        (stresses, lasting)
    }

    fn respond(&self, point: usize, strain: Strain) -> Response {
        let before = &self.lasting[point];
        match (&self.yielding, &self.shearing) {
            (Some(yielding), _) => yielding.respond(&self.material, strain, before),
            (None, Some(shearing)) => shearing.respond(&self.material, strain, before),
            (None, None) => Response {
                stress: self.material.stress(strain),
                tangent: elastic_tangent(&self.material),
                lasting: *before,
            },
        }
    }

    fn stress(&self, point: usize, strain: Strain) -> Stress {
        match (&self.yielding, &self.shearing) {
            (Some(_), _) => self.respond(point, strain).stress,
            (None, Some(shearing)) => shearing.stress(&self.material, strain, &self.lasting[point]),
            (None, None) => self.material.stress(strain),
        }
    }

    /// Whether it is ground that a shape would turn inside out, which its strain cannot tell.
    pub fn is_folded(&self, moved: &Nodal) -> bool {
        self.shearing.is_some()
            && self.points.iter().any(|p| {
                let [[a, b], [c, d]] = deformation(&p.gradients, moved);
                a * d - b * c <= 0.0
            })
    }

    /// Whether it can keep a new shape.
    pub fn can_yield(&self) -> bool {
        self.yielding.is_some() || self.shearing.is_some()
    }

    /// The most lasting stretch near each corner. Ground does not count, which slides without breaking.
    pub fn stretch_at_corners(&self) -> [f64; 4] {
        if self.shearing.is_some() {
            return [0.0; 4];
        }
        // Points run through y first, then x, both from -1 to 1.
        [0, 6, 8, 2].map(|point| self.lasting[point].amount)
    }

    /// How much it has sheared for good near each node. Zero for all but ground.
    pub fn slid_at_nodes(&self) -> [f64; 8] {
        if self.shearing.is_none() {
            return [0.0; 8];
        }
        // Corners, then the middles of the sides, both anticlockwise from the lower left.
        [0, 6, 8, 2, 3, 7, 5, 1].map(|point| self.lasting[point].amount)
    }

    /// The most von Mises stress it can carry where it has stretched the most.
    pub fn most_stress(&self) -> f64 {
        let stretch = self.lasting.iter().map(|l| l.amount).fold(0.0, f64::max);
        (self.yielding).map_or(f64::INFINITY, |y| y.stress + y.hardening * stretch)
    }

    /// The same for the most shear stress in ground.
    pub fn most_shear(&self) -> f64 {
        let slid = self.lasting.iter().map(|l| l.amount).fold(0.0, f64::max);
        (self.shearing).map_or(f64::INFINITY, |s| s.limit(slid))
    }

    /// Stress at some local positions, for ground on the area it has now. Lasting strain is blended
    /// between integration points.
    pub fn stresses_at<const N: usize>(
        &self,
        nodes: &Nodal,
        moved: &Nodal,
        at: [Vec2; N],
    ) -> [Stress; N] {
        let Some(shearing) = &self.shearing else {
            return at.map(|at| self.stress_at(nodes, moved, at));
        };
        // Ground slides too unevenly within an element to blend its strain. Its stress has a limit.
        let of_points: PerPoint<Stress> = std::array::from_fn(|i| {
            let strain = green_strain(deformation(&self.points[i].gradients, moved));
            shearing.true_stress(&self.material, strain, &self.lasting[i])
        });
        let of_fibres = self.fibre_stress(moved).0;
        at.map(|at| {
            let of_each = of_points.iter().zip(blend(at));
            of_each.fold(of_fibres, |sum, (s, weight)| {
                sum.plus(Stress {
                    xx: weight * s.xx,
                    yy: weight * s.yy,
                    xy: weight * s.xy,
                })
            })
        })
    }

    fn stress_at(&self, nodes: &Nodal, moved: &Nodal, at: Vec2) -> Stress {
        let mut elastic = strain_at(nodes, moved, at);
        if self.yielding.is_some() {
            for (weight, lasting) in blend(at).iter().zip(&self.lasting) {
                elastic.xx -= weight * lasting.strain.xx;
                elastic.yy -= weight * lasting.strain.yy;
                elastic.gamma_xy -= weight * lasting.strain.gamma_xy;
            }
        }
        (self.material.stress(elastic)).plus(self.fibre_stress(moved).0)
    }

    /// The force each node needs to hold the element in this shape.
    pub fn force(&self, moved: &Nodal, friction: Friction) -> Nodal {
        let mut force = [[0.0; 2]; 8];
        let (of_fibres, _) = self.fibre_stress(moved);
        let (rubbing, _) = self.rubbing(moved);
        for (i, p) in self.points.iter().enumerate() {
            let f = deformation(&p.gradients, moved);
            let stress = self.stress(i, green_strain(f));
            let s = with_friction(stress, [of_fibres, rubbing], friction, i);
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
        let (of_fibres, slope) = self.fibre_stress(moved);
        let (rubbing, rubbing_slope) = self.rubbing(moved);
        // How the stretch of the fibres changes with each movement, times the volume.
        let mut stretching = [0.0; 16];
        for (i, p) in self.points.iter().enumerate() {
            let f = deformation(&p.gradients, moved);
            let Response {
                stress, tangent, ..
            } = self.respond(i, green_strain(f));
            let mut s = with_friction(stress, [of_fibres, rubbing], friction, i);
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
            if let Some(fibres) = &self.fibres {
                for (sum, e) in stretching.iter_mut().zip(strain.as_flattened()) {
                    *sum += p.volume * fibres.stretch(*e);
                }
            }
            let scale = gain * p.volume;
            let mut at = 0;
            for b in 0..8 {
                let [gx, gy] = p.gradients[b];
                let along = [
                    (s.xx * gx + s.xy * gy) * p.volume,
                    (s.xy * gx + s.yy * gy) * p.volume,
                ];
                let stress = strain[b].map(|e| {
                    let of = |[a, b, c]: [f64; 3]| a * e.xx + b * e.yy + c * e.gamma_xy;
                    Stress {
                        xx: of(tangent[0]),
                        yy: of(tangent[1]),
                        xy: of(tangent[2]),
                    }
                });
                for (axis_b, stress) in stress.iter().enumerate() {
                    // What each entry above gets for each unit of the gradient of its node.
                    let of_axis = [0, 1].map(|axis_a| {
                        let [x, y] = f[axis_a];
                        let geometric = if axis_a == axis_b { along } else { [0.0; 2] };
                        [
                            scale * (x * stress.xx + y * stress.xy) + geometric[0],
                            scale * (y * stress.yy + x * stress.xy) + geometric[1],
                        ]
                    });
                    let (above, rest) = k[at..].split_at_mut(2 * b);
                    let own = &mut rest[..=axis_b];
                    let [[xx, xy], [yx, yy]] = of_axis;
                    for ([x, y], [gx, gy]) in above.as_chunks_mut().0.iter_mut().zip(&p.gradients) {
                        *x += gx * xx + gy * xy;
                        *y += gx * yx + gy * yy;
                    }
                    for (k, [x, y]) in own.iter_mut().zip(of_axis) {
                        *k += gx * x + gy * y;
                    }
                    at += 2 * b + axis_b + 1;
                }
            }
        }
        if self.fibres.is_some() {
            let volume: f64 = self.points.iter().map(|p| p.volume).sum();
            let mut at = 0;
            for b in 0..16 {
                for a in 0..=b {
                    k[at] += (slope + (gain - 1.0) * rubbing_slope) * stretching[a] * stretching[b]
                        / volume;
                    at += 1;
                }
            }
        }
        k
    }
}

/// Friction in the body of an element goes by its own stress, and that in fibres by `rubbing`.
fn with_friction(
    body: Stress,
    [of_fibres, rubbing]: [Stress; 2],
    friction: Friction,
    point: usize,
) -> Stress {
    let Friction { time, rate, past } = friction;
    let past = &past[point];
    let of = |body: f64, fibres: f64, rubbing: f64, past: f64| {
        body + fibres + time * (rate * (body + rubbing) + past)
    };
    Stress {
        xx: of(body.xx, of_fibres.xx, rubbing.xx, past.xx),
        yy: of(body.yy, of_fibres.yy, rubbing.yy, past.yy),
        xy: of(body.xy, of_fibres.xy, rubbing.xy, past.xy),
    }
}

/// Weights that carry values from the integration points to a local position.
fn blend(at: Vec2) -> PerPoint<f64> {
    let along = |x: f64| {
        let end = GAUSS_3[2].0;
        let t = x / end;
        [t * (t - 1.0) / 2.0, 1.0 - t * t, t * (t + 1.0) / 2.0]
    };
    let (x, y) = (along(at[0]), along(at[1]));
    std::array::from_fn(|i| x[i / 3] * y[i % 3])
}

/// Strain at a local position in an element, with what has become lasting.
pub(crate) fn strain_at(nodes: &Nodal, moved: &Nodal, at: Vec2) -> Strain {
    green_strain(deformation(&gradients(nodes, at).0, moved))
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
        past: &[NO_STRESS; 9],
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
        let yielding = Yielding {
            stress: 10.0,
            hardening: 50.0,
            stretch: 1.0,
        };
        let shearing = Shearing {
            strength: 5.0,
            hardening: 20.0,
        };
        for (yielding, shearing) in [(None, None), (Some(yielding), None), (None, Some(shearing))] {
            let element = LargeElement {
                yielding,
                shearing,
                ..element()
            };
            check_stiffness(&element);
        }
        // The shape is about as long as it was and higher in one half, so these pull and push.
        for along in [[0.3, 1.0], [1.0, 0.0], [1.0, -0.4]] {
            let mut element = element();
            element.only_pull(along);
            check_stiffness(&element);
        }
    }

    fn check_stiffness(element: &LargeElement) {
        let past = element.settle(&moved(0.02)).0.map(|s| Stress {
            xx: -3.0 * s.xx,
            yy: -3.0 * s.yy,
            xy: -3.0 * s.xy,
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
    fn each_corner_reads_the_nearest_point() {
        let mut element = element();
        for (lasting, (at, _)) in element.lasting.iter_mut().zip(gauss_3x3()) {
            lasting.amount = at[0] + 10.0 * at[1];
        }
        let end = GAUSS_3[2].0;
        let corners = [[-1.0, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]];
        let expected = corners.map(|[x, y]: Vec2| end * x + 10.0 * end * y);
        assert_eq!(element.stretch_at_corners(), expected);
        // Steel that shares a node with ground must not break because the ground slid.
        element.shearing = Some(Shearing {
            strength: 1.0,
            hardening: 1.0,
        });
        assert_eq!(element.stretch_at_corners(), [0.0; 4]);
        let expected = crate::element::LOCAL_NODES.map(|[x, y]: Vec2| end * x + 10.0 * end * y);
        assert_eq!(element.slid_at_nodes(), expected);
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
