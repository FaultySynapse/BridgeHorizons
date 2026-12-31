use crate::joint::{areas_given_up, bodies};
use crate::{ModelError, Site, Structure, joints};

/// What a structure costs: each member's volume times its material's cost per volume, and a price
/// for the area of each joint, including those with the ground. Material that members do not both
/// keep is paid once.
///
/// PLACEHOLDER: what is trimmed is free (#165).
///
/// `width` is the out-of-plane size of the structure in metres.
pub fn structure_cost(structure: &Structure, site: &Site, width: f64) -> Result<f64, ModelError> {
    if !(width.is_finite() && width > 0.0) {
        return Err(ModelError::InvalidWidth);
    }
    let joints = joints(structure, site)?;
    // Not `sum`, which gives -0 for an empty structure.
    let gone = areas_given_up(&joints, structure.members.len());
    let bodies = bodies(structure, site)?;
    let materials = (bodies.iter().zip(&gone)).fold(0.0, |total, (body, gone)| {
        // It cannot be less than nothing, up to rounding.
        let area = (body.area() - gone).max(0.0);
        total + area * width * body.material.properties().cost_per_volume
    });
    Ok(joints
        .iter()
        .fold(materials, |total, joint| total + joint.cost(width)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        Anchor, CurveType, JointSetting, JointType, MaterialId, Member, PartId, Placement, Point,
        Station,
    };

    fn beam(material: MaterialId) -> Member {
        beam_at(material, 0.0)
    }

    fn beam_at(material: MaterialId, y: f64) -> Member {
        let station = |x| Station {
            position: Point { x, y },
            height: 0.5,
        };
        Member {
            road: false,
            placement: Placement::default(),
            material,
            curve: CurveType::Straight,
            stations: vec![station(0.0), station(10.0)],
        }
    }

    #[test]
    fn cost_is_volume_times_unit_cost_summed_over_members() {
        let concrete = beam_at(MaterialId::Concrete, 3.0);
        let structure = Structure::from(vec![beam(MaterialId::Steel), concrete]);
        let volume = 10.0 * 0.5 * 4.0;
        let expected = volume
            * (MaterialId::Steel.properties().cost_per_volume
                + MaterialId::Concrete.properties().cost_per_volume);
        assert!(
            (structure_cost(&structure, &Site::default(), 4.0).unwrap() - expected).abs() < 1e-9
        );
    }

    #[test]
    fn a_road_surface_is_free() {
        let mut structure = Structure::from(vec![beam(MaterialId::Steel)]);
        let cost =
            |structure: &Structure| structure_cost(structure, &Site::default(), 4.0).unwrap();
        let bare = cost(&structure);
        structure.members[0].road = true;
        assert_eq!(cost(&structure), bare);
    }

    #[test]
    fn each_joint_adds_a_price_for_the_area_it_covers() {
        let cost =
            |structure: &Structure, site: &Site| structure_cost(structure, site, 4.0).unwrap();
        let (open, ground) = (
            Site::default(),
            Site {
                anchors: vec![Anchor {
                    body: beam(MaterialId::Concrete),
                    goes_on: None,
                }],
            },
        );
        let one = Structure::from(vec![beam(MaterialId::Steel)]);
        let mut two = Structure::from(vec![beam(MaterialId::Steel), beam(MaterialId::Steel)]);
        let steel = cost(&one, &open);
        // All of them cover the whole beam.
        let covered = 125.0 * 10.0 * 0.5 * 4.0;
        assert!((cost(&one, &ground) - steel - covered).abs() < 1e-6);
        // The second lies in the first, so all of its material is there already.
        assert!((cost(&two, &ground) - steel - 3.0 * covered).abs() < 1e-6);
        two.joints = vec![JointSetting {
            between: [PartId::Member(0), PartId::Member(1)],
            near: Point { x: 5.0, y: 0.0 },
            joint: JointType::Bolted,
        }];
        assert!((cost(&two, &open) - 2.0 * steel - covered).abs() < 1e-6);
        two.joints[0].joint = JointType::Separate;
        assert!((cost(&two, &open) - 2.0 * steel).abs() < 1e-9);
        // Half as much overlap costs half as much, and it does not matter that only one is kept there.
        for station in &mut two.members[1].stations {
            station.position.x += 5.0;
        }
        two.joints[0].near = Point { x: 7.5, y: 0.0 };
        for joint in [
            JointType::Bolted,
            JointType::Slide { kept: None },
            JointType::Glued { kept: None },
        ] {
            two.joints[0].joint = joint;
            let kept_twice = if joint == JointType::Bolted { 2.0 } else { 1.5 };
            let expected = kept_twice * steel + covered / 2.0;
            assert!((cost(&two, &open) - expected).abs() < 1e-6, "{joint:?}");
        }
    }

    #[test]
    fn merged_material_is_paid_once_even_where_three_meet() {
        // Three lie on each other from 0 to 10 m, 2 to 12 m and 4 to 14 m.
        let members: Vec<Member> = [0.0, 2.0, 4.0]
            .map(|shift| {
                let mut member = beam(MaterialId::Steel);
                for station in &mut member.stations {
                    station.position.x += shift;
                }
                member
            })
            .to_vec();
        let mut structure = Structure::from(members);
        let cost = |structure: &Structure| {
            let joints = joints(structure, &Site::default()).unwrap();
            let prices: f64 = joints.iter().map(|j| j.cost(4.0)).sum();
            let price = MaterialId::Steel.properties().cost_per_volume * 0.5 * 4.0;
            (structure_cost(structure, &Site::default(), 4.0).unwrap() - prices) / price
        };
        assert!((cost(&structure) - 14.0).abs() < 1e-6);
        // The first two only share 8 m, of which the third has 6 m. There all are one solid through
        // it, and beside it the two stay whole. It does not matter which of them comes first.
        let shifts = structure.members.clone();
        for order in [
            [0, 1, 2],
            [0, 2, 1],
            [1, 0, 2],
            [1, 2, 0],
            [2, 0, 1],
            [2, 1, 0],
        ] {
            structure.members = order.map(|i: usize| shifts[i].clone()).to_vec();
            let place = |member: usize| order.iter().position(|&i| i == member).unwrap();
            structure.joints = vec![JointSetting {
                between: [PartId::Member(place(0)), PartId::Member(place(1))],
                near: Point { x: 6.0, y: 0.0 },
                joint: JointType::Bolted,
            }];
            assert!((cost(&structure) - 16.0).abs() < 1e-6, "{order:?}");
        }
    }

    #[test]
    fn rejects_invalid_width() {
        for width in [0.0, -4.0, f64::NAN, f64::INFINITY] {
            assert_eq!(
                structure_cost(&Structure::default(), &Site::default(), width),
                Err(ModelError::InvalidWidth)
            );
        }
    }

    #[test]
    fn empty_structure_is_free() {
        let cost = structure_cost(&Structure::default(), &Site::default(), 4.0).unwrap();
        assert!(cost == 0.0 && cost.is_sign_positive());
    }
}
