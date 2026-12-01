// Reference data (departments, categories, localities). Idempotent: safe to run on every start.
// Locality coordinates are APPROXIMATE centres used only to centre the map; they are not official
// boundaries. Load official ward boundaries before any real deployment.

const DEPARTMENTS = [
  ['ROADS', 'Roads & Footpaths'],
  ['SANITATION', 'Sanitation & Solid Waste'],
  ['ELECTRICAL', 'Street Lighting & Electrical'],
  ['WATER', 'Water & Drainage'],
  ['PARKS', 'Parks & Public Facilities'],
  ['TRAFFIC', 'Traffic & Public Safety'],
  ['PLANNING', 'Planning & Community Development'],
]

// [code, name, icon, department, slaDays, [[subCode, subName], ...]]
const ISSUE_CATEGORIES = [
  ['streetlight_electrical', 'Streetlight & Electrical', 'lightbulb', 'ELECTRICAL', 3,
    [['broken_streetlight', 'Broken streetlight'], ['damaged_lamp_post', 'Damaged lamp post'], ['exposed_wiring', 'Exposed public wiring']]],
  ['garbage_sanitation', 'Garbage & Sanitation', 'trash', 'SANITATION', 2,
    [['overflowing_bin', 'Overflowing bin'], ['missed_collection', 'Missed collection'], ['illegal_dumping', 'Illegal dumping'], ['unclean_public_space', 'Unclean public space']]],
  ['road_footpath', 'Road & Footpath', 'road', 'ROADS', 7,
    [['pothole', 'Pothole'], ['damaged_road_footpath', 'Damaged road / footpath'], ['open_manhole', 'Open manhole'], ['damaged_divider', 'Damaged divider']]],
  ['water_drainage', 'Water & Drainage', 'water', 'WATER', 3,
    [['water_leak', 'Water leakage'], ['blocked_drain', 'Blocked drain'], ['waterlogging', 'Waterlogging'], ['damaged_drain_cover', 'Damaged drainage cover'], ['supply_problem', 'Public water-supply problem']]],
  ['public_spaces', 'Public Spaces & Facilities', 'building', 'PARKS', 10,
    [['park_equipment', 'Damaged park equipment'], ['bench', 'Damaged bench'], ['public_toilet', 'Public toilet problem'], ['neglected_space', 'Neglected community space']]],
  ['safety_signage', 'Public Safety & Signage', 'sign', 'TRAFFIC', 5,
    [['damaged_sign', 'Damaged / missing traffic sign'], ['faded_crossing', 'Faded crossing'], ['damaged_barrier', 'Damaged barrier'], ['missing_warning', 'Missing warning']]],
]

const FACILITY_CATEGORIES = [
  ['streetlight_install', 'Streetlight installation', 'lightbulb', 'ELECTRICAL', 30],
  ['dustbin_install', 'Public dustbin installation', 'trash', 'SANITATION', 30],
  ['drinking_water', 'Public drinking-water facility', 'water', 'WATER', 45],
  ['road_pedestrian', 'Road & pedestrian infrastructure', 'road', 'ROADS', 60],
  ['public_transport', 'Public transport facility', 'bus', 'TRAFFIC', 60],
  ['amenities_community', 'Public amenities & community spaces', 'building', 'PARKS', 60],
  ['drainage_sanitation', 'Drainage & sanitation infrastructure', 'drain', 'WATER', 60],
  ['other_community', 'Other community development request', 'pin', 'PLANNING', 60],
]

const LOCALITIES = [
  ['Kolkata', 'Salt Lake (Bidhannagar)', 22.5867, 88.4171],
  ['Kolkata', 'Park Street', 22.5535, 88.3520],
  ['Kolkata', 'Jadavpur', 22.4991, 88.3710],
  ['Kolkata', 'Behala', 22.4989, 88.3188],
  ['Kolkata', 'Garia', 22.4637, 88.3837],
  ['Kolkata', 'Dum Dum', 22.6225, 88.4210],
  ['Kolkata', 'Tollygunge', 22.4985, 88.3470],
  ['Kolkata', 'Ballygunge', 22.5270, 88.3650],
  ['Howrah', 'Howrah Station Area', 22.5839, 88.3426],
  ['Howrah', 'Shibpur', 22.5530, 88.3115],
  ['Howrah', 'Santragachi', 22.5833, 88.2833],
  ['Howrah', 'Liluah', 22.6290, 88.3270],
]

function seedReference(db) {
  db.transaction(() => {
    const addDept = db.prepare('INSERT OR IGNORE INTO departments (code, name) VALUES (?, ?)')
    DEPARTMENTS.forEach(([c, n]) => addDept.run(c, n))
    const deptId = (code) => db.prepare('SELECT id FROM departments WHERE code = ?').get(code).id

    const findCat = db.prepare('SELECT id FROM categories WHERE kind = ? AND code = ?')
    const addCat = db.prepare(`INSERT INTO categories (kind, parent_id, code, name, icon, department_id, sla_days, sort_order)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    const upsertCat = (kind, parentId, code, name, icon, dept, sla, order) => {
      const hit = findCat.get(kind, code)
      if (hit) return hit.id
      return Number(addCat.run(kind, parentId, code, name, icon, deptId(dept), sla, order).lastInsertRowid)
    }
    ISSUE_CATEGORIES.forEach(([code, name, icon, dept, sla, subs], i) => {
      const parent = upsertCat('issue', null, code, name, icon, dept, sla, i)
      subs.forEach(([sc, sn], j) => upsertCat('issue', parent, sc, sn, icon, dept, sla, j))
    })
    FACILITY_CATEGORIES.forEach(([code, name, icon, dept, sla], i) => upsertCat('facility', null, code, name, icon, dept, sla, i))

    const addLoc = db.prepare('INSERT OR IGNORE INTO localities (city, name, latitude, longitude) VALUES (?, ?, ?, ?)')
    LOCALITIES.forEach((l) => addLoc.run(...l))
  })()
}

module.exports = { seedReference }
