//! Turns the solver's mesh and answers into triangles and values to draw.

use std::collections::HashMap;
use std::ops::Range;

use bh_fea::{Loads, Mesh, Solution, Solver, Strain, Stress, Vec2};
use bh_model::Material;

use crate::build::{Part, Parts};
use crate::forces::{OutsideForce, Pieces, from_ground};

/// The analysed members as triangles. Members do not share nodes, so that results stay sharp
/// where they overlap.
#[derive(Debug, Clone, PartialEq)]
pub struct AnalysisMesh {
    pub nodes: Vec<Vec2>,
    /// Anticlockwise.
    pub triangles: Vec<[usize; 3]>,
    /// The nodes of each member, in the order of the structure. Copies made when something
    /// breaks are not among them: they come after all of these.
    pub members: Vec<Range<usize>>,
    /// The triangles of each member. A break leaves them as they are.
    pub member_triangles: Vec<Range<usize>>,
    /// The nodes along every road surface, in pairs that lie next to each other. Each piece of a broken
    /// road keeps its own.
    pub road: Vec<[usize; 2]>,
    /// The ground that slides. It never breaks, so it is the same on every mesh of a test.
    pub soil: SoilMesh,
    /// The ground that can break.
    pub pilings: PilingMesh,
}

/// Anchors that can break as triangles, with nodes of their own. Those as built come first, and then
/// copies in the order that breaks made them.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct PilingMesh {
    pub nodes: Vec<Vec2>,
    /// Anticlockwise. A break leaves as many.
    pub triangles: Vec<[usize; 3]>,
    /// The triangles of every anchor of the site, in order. Those that cannot break have none.
    pub anchors: Vec<Range<usize>>,
}

/// What a node of a [`PilingMesh`] does.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct PilingState {
    /// Metres.
    pub displacement: Vec2,
    pub stress: Share,
}

/// Anchors that slide as triangles, with nodes of their own.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct SoilMesh {
    pub nodes: Vec<Vec2>,
    /// Anticlockwise.
    pub triangles: Vec<[usize; 3]>,
    /// The triangles of every anchor of the site, in order. Those that do not slide have none.
    pub anchors: Vec<Range<usize>>,
}

/// What a node of a [`SoilMesh`] does.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct SoilState {
    /// Metres.
    pub displacement: Vec2,
    /// How much the soil there has sheared for good. 0 in a still picture.
    pub slid: f64,
    /// Its shear as a share of what it can take, before it has slid. At 1 it slides. In a still picture
    /// it goes on past that instead. While it slides it takes a little more than at first.
    pub stress: Share,
}

/// Stress, strain and movement have one value per node of the [`AnalysisMesh`].
#[derive(Debug, Clone, PartialEq)]
pub struct AnalysisResult {
    /// A material that gives way before it breaks goes past 1 while it stretches.
    pub stress: Vec<Share>,
    pub strain: Vec<Stretch>,
    /// Metres.
    pub displacements: Vec<Vec2>,
    /// The weight of each piece of a member, at its centre of mass. The number of these depends
    /// only on the mesh.
    pub weights: Vec<OutsideForce>,
    /// What the ground does to each member joined to it. The number of these never changes.
    pub ground: Vec<OutsideForce>,
    /// How each joint fares that can give way. The number of these never changes.
    pub bonds: Vec<BondState>,
    /// One for each node of the [`SoilMesh`].
    pub soil: Vec<SoilState>,
    /// One for each node of the [`PilingMesh`].
    pub pilings: Vec<PilingState>,
}

/// How the bolts or the glue of one joint are doing.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BondState {
    /// Which of [`bh_model::joints`] it is.
    pub joint: usize,
    /// How much of what it can take is used where it is pulled hardest, where 1 is the limit. 0 if
    /// nothing of it is left.
    pub used: f64,
    /// The share of it that still holds.
    pub left: f64,
    /// Whether it is only how ground that slides clings to what is in it.
    pub clings: bool,
}

impl BondState {
    /// Whether it has let go anywhere. What is left may still hold.
    pub fn has_let_go(&self) -> bool {
        self.left < 1.0
    }
}

/// How much of what a material can take is used at a point, where 1 is the limit.
///
/// Both are kept because in shear they are about equal. A single number would jump from one sign
/// to the other between neighbours, and a picture blended from it would show no stress there.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Share {
    /// Never negative.
    pub tension: f64,
    /// Never negative.
    pub compression: f64,
}

impl Share {
    /// The one closer to its limit, with compression negative.
    pub fn signed(self) -> f64 {
        if self.tension >= self.compression {
            self.tension
        } else {
            -self.compression
        }
    }

    /// The one closer to its limit. Never negative.
    pub fn worst(self) -> f64 {
        self.tension.max(self.compression)
    }
}

/// How much longer and how much shorter material has become at a point, in the directions where each
/// is most, as shares of its length as built. Pulled one way it also gets a little thinner across, so
/// both are often there.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Stretch {
    /// Never negative.
    pub longer: f64,
    /// Never negative.
    pub shorter: f64,
}

impl From<Strain> for Stretch {
    fn from(Strain { xx, yy, gamma_xy }: Strain) -> Self {
        let middle = (xx + yy) / 2.0;
        // Far faster than `hypot`, and no strain is too large to square.
        let radius = ((xx - yy).powi(2) + gamma_xy.powi(2)).sqrt() / 2.0;
        Self {
            longer: (middle + radius).max(0.0),
            shorter: (radius - middle).max(0.0),
        }
    }
}

/// An element's corners cut off at its midsides, then the square that is left.
pub(crate) const TRIANGLES: [[usize; 3]; 6] = [
    [0, 4, 7],
    [1, 5, 4],
    [2, 6, 5],
    [3, 7, 6],
    [4, 5, 6],
    [4, 6, 7],
];

// Members come first in the solver's model, so their nodes and elements keep their numbers.

pub(crate) fn read_mesh(mesh: &Mesh, parts: &Parts) -> AnalysisMesh {
    let members = parts.members();
    let elements = members.last().map_or(0, |m| m.elements.end);
    AnalysisMesh {
        nodes: mesh.nodes[..node_count(members)].to_vec(),
        triangles: mesh.elements[..elements]
            .iter()
            .flat_map(|e| TRIANGLES.map(|t| t.map(|i| e.nodes[i])))
            .collect(),
        members: members.iter().map(|m| m.nodes.clone()).collect(),
        member_triangles: member_triangles(members),
        road: parts.along_road(mesh),
        soil: read_soil(mesh, parts),
        pilings: read_pilings(mesh, parts, &piling_nodes(parts).collect::<Vec<_>>()),
    }
}

pub(crate) fn member_triangles(members: &[Part]) -> Vec<Range<usize>> {
    (members.iter())
        .map(|m| m.elements.start * TRIANGLES.len()..m.elements.end * TRIANGLES.len())
        .collect()
}

/// `pieces` are those of the mesh, and `weight` is what the members weigh.
pub(crate) fn read_result(
    solver: &Solver,
    solution: &Solution,
    parts: &Parts,
    pieces: &Pieces,
    weight: &Loads,
) -> AnalysisResult {
    let members = parts.members();
    let model = solver.model();
    let count = node_count(members);
    let mut stress = Vec::with_capacity(count);
    let mut strain = Vec::with_capacity(count);
    for member in members {
        let nodes = |element: usize| model.mesh.elements[element].nodes;
        let stresses: Vec<Stress> = averages(member, nodes, |e| solver.nodal_stresses(solution, e));
        stress.extend((stresses.iter()).map(|s| share_of_limit(s, &member.material)));
        let strains: Vec<Strain> = averages(member, nodes, |e| solver.nodal_strains(solution, e));
        strain.extend(strains.into_iter().map(Stretch::from));
    }
    let ground = |part: &Part| -> Vec<(Vec2, Share)> {
        let nodes = |element: usize| model.mesh.elements[element].nodes;
        let stresses = averages(part, nodes, |e| solver.nodal_stresses(solution, e));
        let shares = stresses.iter().map(|s| share_of_limit(s, &part.material));
        let displacements = &solution.displacements[part.nodes.clone()];
        (displacements.iter().copied().zip(shares)).collect()
    };
    AnalysisResult {
        stress,
        strain,
        displacements: solution.displacements[..count].to_vec(),
        weights: pieces.weights(
            &model.mesh.nodes[..count],
            &solution.displacements[..count],
            &weight.at_nodes()[..count],
        ),
        ground: from_ground(
            model,
            parts,
            &solution.displacements,
            &solver.pushes(solution),
        ),
        bonds: parts.bonds(model, &solver.bonds_used(solution)),
        soil: (soil(parts).flat_map(ground))
            .map(|(displacement, stress)| SoilState {
                displacement,
                slid: 0.0,
                stress,
            })
            .collect(),
        pilings: (pilings(parts).flat_map(ground))
            .map(|(displacement, stress)| PilingState {
                displacement,
                stress,
            })
            .collect(),
    }
}

/// Whether ground of this material can break. Soil slides instead.
///
/// PLACEHOLDER: metal would give way before it breaks, and as ground it does neither.
pub(crate) fn can_ground_break(material: &Material) -> bool {
    material.slides_at.is_none() && material.ductility == 0.0
}

/// The anchors that can break.
pub(crate) fn pilings(parts: &Parts) -> impl Iterator<Item = &Part> {
    let anchors = &parts.all()[parts.members().len()..];
    (anchors.iter()).filter(|part| can_ground_break(&part.material))
}

/// The nodes of those as built.
pub(crate) fn piling_nodes(parts: &Parts) -> impl Iterator<Item = usize> {
    pilings(parts).flat_map(|part| part.nodes.clone())
}

/// `nodes` are all those of the pilings, as built and copied.
pub(crate) fn read_pilings(mesh: &Mesh, parts: &Parts, nodes: &[usize]) -> PilingMesh {
    let numbers: HashMap<usize, usize> = nodes.iter().enumerate().map(|(i, &n)| (n, i)).collect();
    let mut read = PilingMesh {
        nodes: nodes.iter().map(|&node| mesh.nodes[node]).collect(),
        ..PilingMesh::default()
    };
    for part in &parts.all()[parts.members().len()..] {
        let first = read.triangles.len();
        if can_ground_break(&part.material) {
            let elements = mesh.elements[part.elements.clone()].iter();
            (read.triangles)
                .extend(elements.flat_map(|e| TRIANGLES.map(|t| t.map(|i| numbers[&e.nodes[i]]))));
        }
        read.anchors.push(first..read.triangles.len());
    }
    read
}

/// The anchors of soil. A break leaves their nodes and elements as they are.
pub(crate) fn soil(parts: &Parts) -> impl Iterator<Item = &Part> {
    let anchors = &parts.all()[parts.members().len()..];
    (anchors.iter()).filter(|part| part.material.slides_at.is_some())
}

pub(crate) fn read_soil(mesh: &Mesh, parts: &Parts) -> SoilMesh {
    let mut read = SoilMesh::default();
    for part in &parts.all()[parts.members().len()..] {
        let first_triangle = read.triangles.len();
        if part.material.slides_at.is_some() {
            let first = read.nodes.len();
            let number = |node: usize| node - part.nodes.start + first;
            let triangles = (mesh.elements[part.elements.clone()].iter())
                .flat_map(|e| TRIANGLES.map(|t| t.map(|i| number(e.nodes[i]))));
            read.triangles.extend(triangles);
            read.nodes.extend(&mesh.nodes[part.nodes.clone()]);
        }
        read.anchors.push(first_triangle..read.triangles.len());
    }
    read
}

pub(crate) fn node_count(members: &[Part]) -> usize {
    members.last().map_or(0, |m| m.nodes.end)
}

/// A value at each of a member's nodes, averaged over the elements that meet there.
fn averages<T>(
    member: &Part,
    nodes: impl Fn(usize) -> [usize; 8],
    of_element: impl Fn(usize) -> [T; 8],
) -> Vec<T>
where
    T: Into<[f64; 3]> + From<[f64; 3]>,
{
    let mut sums = vec![([0.0; 3], 0.0); member.nodes.len()];
    for element in member.elements.clone() {
        for (node, value) in nodes(element).iter().zip(of_element(element)) {
            let (sum, count) = &mut sums[node - member.nodes.start];
            for (sum, value) in sum.iter_mut().zip(value.into()) {
                *sum += value;
            }
            *count += 1.0;
        }
    }
    (sums.into_iter())
        .map(|(sum, count)| sum.map(|v| v / count).into())
        .collect()
}

/// How close a point is to its limits.
///
/// A material that snaps is judged by its strongest pull and push in any direction, each against
/// its own limit. One that gives way first is judged by the von Mises stress, which decides when
/// it does, against its strength in tension. The stronger of pull and push gets that share, and
/// the other is in proportion. Ground is judged by its shear in the same way, against the shear at
/// which it slides.
pub(crate) fn share_of_limit(stress: &Stress, material: &Material) -> Share {
    let middle = (stress.xx + stress.yy) / 2.0;
    let radius = stress.most_shear();
    let (pull, push) = ((middle + radius).max(0.0), (radius - middle).max(0.0));
    let as_one = if let Some(strength) = material.slides_at {
        Some(radius / strength)
    } else if material.ductility > 0.0 {
        Some(stress.von_mises() / material.tensile_strength)
    } else {
        None
    };
    if let Some(share) = as_one {
        let strongest = pull.max(push);
        if strongest == 0.0 {
            return Share::default();
        }
        return Share {
            tension: share * (pull / strongest),
            compression: share * (push / strongest),
        };
    }
    Share {
        tension: pull / material.tensile_strength,
        compression: push / material.compressive_strength,
    }
}

#[cfg(test)]
mod tests {
    use bh_model::MaterialId;

    use super::*;

    #[test]
    fn share_of_limit_takes_the_direction_closest_to_failing() {
        let concrete = MaterialId::Concrete.properties();
        let share = |xx, yy, xy| share_of_limit(&Stress { xx, yy, xy }, &concrete).signed();
        assert_eq!(share(0.0, 0.0, 0.0), 0.0);
        assert_eq!(share(1.5e6, 0.0, 0.0), 0.5);
        assert_eq!(share(0.0, -15e6, 0.0), -0.5);
        assert_eq!(share(-15e6, -3e6, 0.0), -0.5);
        // Pushed ten times harder than pulled, which this material takes equally well.
        assert_eq!(share(1.2e6, -15e6, 0.0), -0.5);
        assert_eq!(share(1.8e6, -15e6, 0.0), 0.6);
        // Pure shear pulls as hard as it pushes.
        assert!((share(0.0, 0.0, 1.5e6) - 0.5).abs() < 1e-12);
    }

    #[test]
    fn share_of_limit_says_when_steel_gives_way() {
        let steel = MaterialId::Steel.properties();
        let share = |xx, yy, xy| share_of_limit(&Stress { xx, yy, xy }, &steel).signed();
        assert_eq!(share(0.0, 0.0, 0.0), 0.0);
        assert_eq!(share(125e6, 0.0, 0.0), 0.5);
        assert_eq!(share(0.0, -125e6, 0.0), -0.5);
        assert_eq!(share(-250e6, -250e6, 0.0), -1.0);
        // Steel takes only 1/√3 as much in shear.
        assert!((share(0.0, 0.0, 250e6 / 3f64.sqrt()) - 1.0).abs() < 1e-12);
    }

    #[test]
    fn share_of_limit_says_when_soil_slides() {
        let soil = MaterialId::Soil.properties();
        let strength = soil.slides_at.unwrap();
        let share = |xx, yy, xy| share_of_limit(&Stress { xx, yy, xy }, &soil).signed();
        assert_eq!(share(0.0, 0.0, 0.0), 0.0);
        // Squeezed evenly, it never slides.
        assert_eq!(share(-1e6, -1e6, 0.0), 0.0);
        assert!((share(-1e6, -1e6 - strength, 0.0) + 0.5).abs() < 1e-9);
        assert!((share(0.0, 0.0, strength) - 1.0).abs() < 1e-12);
    }

    #[test]
    fn shear_is_near_both_limits() {
        let shear = Stress {
            xx: 0.0,
            yy: 0.0,
            xy: 1.5e6,
        };
        let concrete = share_of_limit(&shear, &MaterialId::Concrete.properties());
        assert!((concrete.tension - 0.5).abs() < 1e-12);
        // It takes ten times as much compression.
        assert!((concrete.compression - 0.05).abs() < 1e-12);
        let steel = share_of_limit(&shear, &MaterialId::Steel.properties());
        assert!(steel.worst() > 0.0);
        assert!((steel.tension - steel.compression).abs() < 1e-12);
    }

    #[test]
    fn stress_in_one_direction_leaves_the_other_share_at_zero() {
        for material in [MaterialId::Steel, MaterialId::Timber] {
            let properties = material.properties();
            let along = |xx| Stress {
                xx,
                yy: 0.0,
                xy: 0.0,
            };
            let half = 0.5 * properties.tensile_strength;
            let (pulled, pushed) = (
                share_of_limit(&along(half), &properties),
                share_of_limit(&along(-half), &properties),
            );
            assert_eq!((pulled.tension, pulled.compression), (0.5, 0.0));
            assert_eq!((pushed.tension, pushed.compression), (0.0, 0.5));
        }
    }

    #[test]
    fn stretch_is_most_along_the_directions_that_only_stretch() {
        let of = |xx, yy, gamma_xy| Stretch::from(Strain { xx, yy, gamma_xy });
        let near = |a: Stretch, longer: f64, shorter: f64| {
            (a.longer - longer).abs() < 1e-15 && (a.shorter - shorter).abs() < 1e-15
        };
        assert!(near(of(0.001, -0.0003, 0.0), 0.001, 0.0003));
        assert!(near(of(-0.001, 0.0003, 0.0), 0.0003, 0.001));
        assert!(near(of(0.001, 0.002, 0.0), 0.002, 0.0));
        // Shear stretches along one diagonal by half its angle, and shortens along the other.
        assert!(near(of(0.0, 0.0, 0.002), 0.001, 0.001));
    }
}
