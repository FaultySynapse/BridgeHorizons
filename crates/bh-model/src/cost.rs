use crate::geometry::covered_area;
use crate::{ModelError, Site, Structure, joints};

/// What a structure costs: each member's volume times its material's cost per volume, and a price
/// for each joint, including those with the ground. Material that merged members share is paid once.
///
/// `width` is the out-of-plane size of the structure in metres.
pub fn structure_cost(structure: &Structure, site: &Site, width: f64) -> Result<f64, ModelError> {
    if !(width.is_finite() && width > 0.0) {
        return Err(ModelError::InvalidWidth);
    }
    let joints = joints(structure, site)?;
    // Not `sum`, which gives -0 for an empty structure.
    let materials = (structure.members.iter().enumerate()).try_fold(0.0, |total, (i, m)| {
        let gone: Vec<_> = (joints.iter())
            .filter(|joint| joint.displaced() == Some(i))
            .map(|joint| joint.region.rings())
            .collect();
        // It cannot be less than nothing, up to rounding.
        let area = (m.area()? - covered_area(&gone)).max(0.0);
        Ok::<f64, ModelError>(total + area * width * m.material.properties().cost_per_volume)
    })?;
    Ok(joints
        .iter()
        .fold(materials, |total, joint| total + joint.joint.cost()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        Anchor, CurveType, JointSetting, JointType, MaterialId, Member, PartId, Point, Station,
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
    fn each_joint_adds_its_price_whatever_its_size() {
        let cost =
            |structure: &Structure, site: &Site| structure_cost(structure, site, 4.0).unwrap();
        let (open, ground) = (
            Site::default(),
            Site {
                anchors: vec![Anchor {
                    body: beam(MaterialId::Concrete),
                }],
            },
        );
        let one = Structure::from(vec![beam(MaterialId::Steel)]);
        let mut two = Structure::from(vec![beam(MaterialId::Steel), beam(MaterialId::Steel)]);
        let steel = cost(&one, &open);
        let (merged, bolted) = (JointType::Merged.cost(), JointType::Bolted.cost());
        assert!(merged > 0.0 && bolted > 0.0);
        assert!((cost(&one, &ground) - steel - bolted).abs() < 1e-9);
        // The second lies in the first, so all of its material is there already.
        assert!((cost(&two, &ground) - steel - merged - 2.0 * bolted).abs() < 1e-6);
        let pin = JointType::Pinned { at: None };
        two.joints = vec![JointSetting {
            between: [PartId::Member(0), PartId::Member(1)],
            near: Point { x: 5.0, y: 0.0 },
            joint: pin,
        }];
        assert!((cost(&two, &open) - 2.0 * steel - pin.cost()).abs() < 1e-9);
        two.joints[0].joint = JointType::Separate;
        assert!((cost(&two, &open) - 2.0 * steel).abs() < 1e-9);
    }

    #[test]
    fn merged_material_is_paid_once_even_where_three_meet() {
        // Three lie on each other from 0 to 10 m, 2 to 12 m and 4 to 14 m.
        let members: Vec<Member> = [0.0, 2.0, 4.0]
            .map(|shift| {
                let mut member = beam(MaterialId::Timber);
                for station in &mut member.stations {
                    station.position.x += shift;
                }
                member
            })
            .to_vec();
        let mut structure = Structure::from(members);
        let cost = |structure: &Structure| {
            let joints = joints(structure, &Site::default()).unwrap();
            let prices: f64 = joints.iter().map(|j| j.joint.cost()).sum();
            let price = MaterialId::Timber.properties().cost_per_volume * 0.5 * 4.0;
            (structure_cost(structure, &Site::default(), 4.0).unwrap() - prices) / price
        };
        assert!((cost(&structure) - 14.0).abs() < 1e-6);
        // With the first two bolted, both keep the 8 m they share. The third merges into them.
        structure.joints = vec![JointSetting {
            between: [PartId::Member(0), PartId::Member(1)],
            near: Point { x: 6.0, y: 0.0 },
            joint: JointType::Bolted,
        }];
        assert!((cost(&structure) - 22.0).abs() < 1e-6);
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
