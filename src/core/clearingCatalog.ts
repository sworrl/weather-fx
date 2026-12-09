// SPDX-License-Identifier: AGPL-3.0-only

export type ClearableBasinMode = 'snow' | 'water' | 'ice' | 'leaves' | 'mist';

export type ClearingMethodCategory =
  | 'vehicle'
  | 'machinery'
  | 'infrastructure'
  | 'thermal'
  | 'natural';

export type ClearingMethodId =
  // Snow (10)
  | 'snow_mack_granite_plow'
  | 'snow_oshkosh_h_blower'
  | 'snow_cat_950_loader'
  | 'snow_unimog_u530'
  | 'snow_pistenbully_600'
  | 'snow_ford_f550_plow'
  | 'snow_trecan_melter'
  | 'snow_hydronic_melt'
  | 'snow_chinook_foehn'
  | 'snow_solar_thaw'
  // Water (10)
  | 'water_vortex_drains'
  | 'water_vactor_2100i'
  | 'water_freightliner_vaccon'
  | 'water_gorman_rupp_pump'
  | 'water_floodgate_sluice'
  | 'water_french_drain'
  | 'water_squeegee_tractor'
  | 'water_aqua_dam'
  | 'water_thermal_evap'
  | 'water_whirlpool_sink'
  // Ice (10)
  | 'ice_international_hv_brine'
  | 'ice_peterbilt_salt'
  | 'ice_cat_140m_grader'
  | 'ice_zamboni_552'
  | 'ice_jet_dryer'
  | 'ice_steam_boiler_truck'
  | 'ice_radiant_infrared'
  | 'ice_acoustic_shatter'
  | 'ice_brine_sprinklers'
  | 'ice_solar_melt'
  // Leaves (10)
  | 'leaves_elgin_pelican'
  | 'leaves_freightliner_vac'
  | 'leaves_john_deere_tractor'
  | 'leaves_bobcat_sweeper'
  | 'leaves_billy_goat_blower'
  | 'leaves_chipper_mulcher'
  | 'leaves_wooden_rakes'
  | 'leaves_dust_devil'
  | 'leaves_crosswind_gust'
  | 'leaves_compost_hearth'
  // Mist (10)
  | 'mist_freightliner_fan'
  | 'mist_heli_downwash'
  | 'mist_airport_fido'
  | 'mist_wind_turbines'
  | 'mist_electrostatic_precip'
  | 'mist_acoustic_horn'
  | 'mist_hygroscopic_flare'
  | 'mist_solar_burnoff'
  | 'mist_katabatic_breeze'
  | 'mist_vortex_intake';

export interface ClearingMethodSpec {
  id: ClearingMethodId;
  mode: ClearableBasinMode;
  name: string;
  shortLabel: string;
  modelName: string;
  category: ClearingMethodCategory;
  buttonLabel: string;
  durationSec: number;
  stages: readonly [string, string, string];
}

export const CLEARING_METHODS: readonly ClearingMethodSpec[] = [
  // ==================== SNOW (10) ====================
  {
    id: 'snow_mack_granite_plow',
    mode: 'snow',
    name: 'Mack Granite 6x4 Plow',
    shortLabel: 'Mack Granite',
    modelName: 'Mack Granite 6x4 Municipal Plow',
    category: 'vehicle',
    buttonLabel: 'Dispatch Mack Plow',
    durationSec: 4.8,
    stages: ['Reversing Alarm On', 'Plow Blade Engaged', 'Salt & Brine Trailing'],
  },
  {
    id: 'snow_oshkosh_h_blower',
    mode: 'snow',
    name: 'Oshkosh H-Series Blower',
    shortLabel: 'Oshkosh Blower',
    modelName: 'Oshkosh H-Series Rotary Blower',
    category: 'vehicle',
    buttonLabel: 'Launch Rotary Blower',
    durationSec: 5.0,
    stages: ['Dual Augers Spinning', 'Chute Rooster Plume', 'Apron Swept Clear'],
  },
  {
    id: 'snow_cat_950_loader',
    mode: 'snow',
    name: 'Caterpillar 950M Pusher',
    shortLabel: 'CAT 950M',
    modelName: 'Caterpillar 950M Wheel Loader',
    category: 'vehicle',
    buttonLabel: 'Deploy CAT Pusher',
    durationSec: 4.9,
    stages: ['Box Pusher Lowered', 'Stacking Snowbank', 'Curb Back-Dragged'],
  },
  {
    id: 'snow_unimog_u530',
    mode: 'snow',
    name: 'Mercedes Unimog U530',
    shortLabel: 'Unimog U530',
    modelName: 'Mercedes-Benz Unimog U530 V-Plow',
    category: 'vehicle',
    buttonLabel: 'Dispatch Unimog V-Plow',
    durationSec: 4.6,
    stages: ['V-Blade Locked', 'Splitting Deep Drift', 'Runoff Channel Open'],
  },
  {
    id: 'snow_pistenbully_600',
    mode: 'snow',
    name: 'PistenBully 600 Snowcat',
    shortLabel: 'PistenBully 600',
    modelName: 'Kassbohrer PistenBully 600 Tracked',
    category: 'vehicle',
    buttonLabel: 'Deploy Tracked Snowcat',
    durationSec: 5.1,
    stages: ['Track Cleats Gripping', '12-Way Blade Shoving', 'Tiller Groomed Dry'],
  },
  {
    id: 'snow_ford_f550_plow',
    mode: 'snow',
    name: 'Ford F-550 Super Duty',
    shortLabel: 'Ford F-550',
    modelName: 'Ford F-550 Super Duty 4x4 V-Plow',
    category: 'vehicle',
    buttonLabel: 'Dispatch F-550 Plow',
    durationSec: 4.3,
    stages: ['Boss V-XT Dropping', 'Curb Pass At Speed', 'Hopper Rock Salt'],
  },
  {
    id: 'snow_trecan_melter',
    mode: 'snow',
    name: 'Trecan 135-PD Snow Melter',
    shortLabel: 'Trecan Melter',
    modelName: 'Trecan 135-PD Portable Melter',
    category: 'machinery',
    buttonLabel: 'Fire Snow Melter',
    durationSec: 4.7,
    stages: ['Burner Jet Ignited', '135T/Hr Thermal Melt', 'Warm Drain Overflow'],
  },
  {
    id: 'snow_hydronic_melt',
    mode: 'snow',
    name: 'Hydronic Heated Slab',
    shortLabel: 'Hydronic Coils',
    modelName: 'Sub-Surface Glycol Hydronic Loops',
    category: 'infrastructure',
    buttonLabel: 'Heat Slab Coils',
    durationSec: 4.4,
    stages: ['Glycol Boiler Active', 'Under-Snow Thaw Melt', 'Dry Vapor Sheen'],
  },
  {
    id: 'snow_chinook_foehn',
    mode: 'snow',
    name: 'Chinook Warm Gust',
    shortLabel: 'Chinook Wind',
    modelName: 'Downslope Foehn Adiabatic Gale',
    category: 'natural',
    buttonLabel: 'Summon Chinook',
    durationSec: 4.2,
    stages: ['Warm Front Arriving', 'Rapid Sublimation', 'Dry Pavement'],
  },
  {
    id: 'snow_solar_thaw',
    mode: 'snow',
    name: 'High-UV Solar Thaw',
    shortLabel: 'Solar Thaw',
    modelName: 'Direct Spring Insolation Melt',
    category: 'natural',
    buttonLabel: 'Trigger Solar Thaw',
    durationSec: 4.5,
    stages: ['Clouds Parting', 'Direct Solar Radiance', 'Basin Sun-Dried'],
  },

  // ==================== WATER (10) ====================
  {
    id: 'water_vortex_drains',
    mode: 'water',
    name: 'Cast-Iron Storm Drains',
    shortLabel: 'Storm Drains',
    modelName: 'Municipal Cast-Iron Grate Trio',
    category: 'infrastructure',
    buttonLabel: 'Open Storm Drains',
    durationSec: 4.3,
    stages: ['Actuating Storm Gates', 'Vortex Drains Open', 'Catch Basins Clear'],
  },
  {
    id: 'water_vactor_2100i',
    mode: 'water',
    name: 'Vactor 2100i Vac Tanker',
    shortLabel: 'Vactor 2100i',
    modelName: 'Vactor 2100i Freightliner 114SD',
    category: 'vehicle',
    buttonLabel: 'Deploy Vactor Tanker',
    durationSec: 4.8,
    stages: ['Boom Arm Extended', 'PD Blower Vacuuming', 'Debris Tank Sealed'],
  },
  {
    id: 'water_freightliner_vaccon',
    mode: 'water',
    name: 'Freightliner Vac-Con',
    shortLabel: 'Vac-Con M2',
    modelName: 'Freightliner M2 Vac-Con Hydro-Jet',
    category: 'vehicle',
    buttonLabel: 'Dispatch Vac-Con',
    durationSec: 4.7,
    stages: ['High-PSI Jetting Line', 'Culvert Vacuum Suction', 'Curbline Dewatered'],
  },
  {
    id: 'water_gorman_rupp_pump',
    mode: 'water',
    name: 'Gorman-Rupp Trash Pump',
    shortLabel: 'Trash Pump',
    modelName: 'Gorman-Rupp Super T6 Diesel Pump',
    category: 'machinery',
    buttonLabel: 'Start Trash Pump',
    durationSec: 4.5,
    stages: ['Diesel Priming Suction', '6-Inch Discharge Arc', 'Sump Pumped Dry'],
  },
  {
    id: 'water_floodgate_sluice',
    mode: 'water',
    name: 'Spillway Sluice Gate',
    shortLabel: 'Sluice Gate',
    modelName: 'Hydraulic Steel Tidal Sluice',
    category: 'infrastructure',
    buttonLabel: 'Raise Floodgate',
    durationSec: 4.2,
    stages: ['Cylinders Unlocking', 'Spillway Bore Discharge', 'Gate Re-Seated'],
  },
  {
    id: 'water_french_drain',
    mode: 'water',
    name: 'Permeable French Drain',
    shortLabel: 'French Drain',
    modelName: 'Sub-Base Aggregate Percolation Grid',
    category: 'infrastructure',
    buttonLabel: 'Open Percolation',
    durationSec: 4.1,
    stages: ['Check Valves Open', 'Full-Width Percolation', 'Dry Sub-Base'],
  },
  {
    id: 'water_squeegee_tractor',
    mode: 'water',
    name: 'Deere Utility Squeegee',
    shortLabel: 'Deere Squeegee',
    modelName: 'John Deere Gator Foam Squeegee Rig',
    category: 'vehicle',
    buttonLabel: 'Run Squeegee Rig',
    durationSec: 4.4,
    stages: ['Wide Foam Blade Down', 'Pushing Sheet Runoff', 'Curb Wiped Dry'],
  },
  {
    id: 'water_aqua_dam',
    mode: 'water',
    name: 'Dewatering Dam Roller',
    shortLabel: 'Aqua-Dam',
    modelName: 'Pressurized Dewatering Tube Barrier',
    category: 'machinery',
    buttonLabel: 'Roll Aqua-Dam',
    durationSec: 4.6,
    stages: ['Tube Anchored', 'Sweeping Standing Water', 'Deck Clear'],
  },
  {
    id: 'water_thermal_evap',
    mode: 'water',
    name: 'Heatwave Flash Evap',
    shortLabel: 'Flash Evap',
    modelName: 'Dry Adiabatic Vapor Plume',
    category: 'natural',
    buttonLabel: 'Trigger Flash Evap',
    durationSec: 4.2,
    stages: ['Dry Air Inflow', 'Vapor Rising Fast', 'Basin Bone Dry'],
  },
  {
    id: 'water_whirlpool_sink',
    mode: 'water',
    name: 'Dual Culvert Whirlpools',
    shortLabel: 'Whirlpools',
    modelName: 'Deep Twin-Shaft Siphon Vortices',
    category: 'natural',
    buttonLabel: 'Open Whirlpools',
    durationSec: 4.3,
    stages: ['Siphons Uncorked', 'Twin Tornado Vortices', 'Sump Empty'],
  },

  // ==================== ICE (10) ====================
  {
    id: 'ice_international_hv_brine',
    mode: 'ice',
    name: 'International HV607 Brine',
    shortLabel: 'Intl HV607',
    modelName: 'International HV607 Anti-Ice Tanker',
    category: 'vehicle',
    buttonLabel: 'Deploy Brine Tanker',
    durationSec: 4.7,
    stages: ['23% NaCl Brine Boom', 'Fracturing Glaze Crust', 'Surface Passivated'],
  },
  {
    id: 'ice_peterbilt_salt',
    mode: 'ice',
    name: 'Peterbilt 348 Salter',
    shortLabel: 'Peterbilt 348',
    modelName: 'Peterbilt 348 Tandem Salt & Gritter',
    category: 'vehicle',
    buttonLabel: 'Dispatch Salt Truck',
    durationSec: 4.8,
    stages: ['Spinner Auger Active', 'Broadcasting Rock Salt', 'Slush Cleared'],
  },
  {
    id: 'ice_cat_140m_grader',
    mode: 'ice',
    name: 'CAT 140M Ice Scarifier',
    shortLabel: 'CAT 140M Grader',
    modelName: 'Caterpillar 140M Motor Grader',
    category: 'vehicle',
    buttonLabel: 'Deploy Ice Grader',
    durationSec: 5.0,
    stages: ['Serrated Moldboard Down', 'Shearing Black Ice', 'Bare Asphalt'],
  },
  {
    id: 'ice_zamboni_552',
    mode: 'ice',
    name: 'Zamboni 552AC Resurfacer',
    shortLabel: 'Zamboni 552AC',
    modelName: 'Frank J. Zamboni 552AC Electric',
    category: 'vehicle',
    buttonLabel: 'Run Zamboni 552AC',
    durationSec: 4.6,
    stages: ['Auger & Towel Bar On', 'Shaving Surface Ice', 'Steam Squeegee Finish'],
  },
  {
    id: 'ice_jet_dryer',
    mode: 'ice',
    name: 'F-650 Jet Thermal De-Icer',
    shortLabel: 'Jet De-Icer',
    modelName: 'Ford F-650 Turbine Thermal Blower',
    category: 'vehicle',
    buttonLabel: 'Fire Jet De-Icer',
    durationSec: 4.5,
    stages: ['Turbine Spooling Up', '900°F ExhaustBlast', 'Steam Stripped Dry'],
  },
  {
    id: 'ice_steam_boiler_truck',
    mode: 'ice',
    name: 'Kenworth T370 Steam Rig',
    shortLabel: 'Kenworth T370',
    modelName: 'Kenworth T370 Culvert Thaw Truck',
    category: 'vehicle',
    buttonLabel: 'Deploy Steam Truck',
    durationSec: 4.7,
    stages: ['Boiler Pressurized', 'Superheated Steam Lance', 'Drain & Glaze Open'],
  },
  {
    id: 'ice_radiant_infrared',
    mode: 'ice',
    name: 'Quartz IR Melt Gantry',
    shortLabel: 'Infrared Gantry',
    modelName: 'Overhead Short-Wave IR Bridge Array',
    category: 'machinery',
    buttonLabel: 'Engage IR Gantry',
    durationSec: 4.4,
    stages: ['Halogen Tubes Hot', 'Sub-Crust Delamination', 'Deck Dry'],
  },
  {
    id: 'ice_acoustic_shatter',
    mode: 'ice',
    name: 'Ultrasonic Ice-Breaker',
    shortLabel: 'Ultrasonic Shatter',
    modelName: 'High-Frequency Piezo Resonance Rig',
    category: 'machinery',
    buttonLabel: 'Pulse Ultrasonic',
    durationSec: 4.3,
    stages: ['Harmonic Lock Acquired', 'Glaze Shattered', 'Shards Cleared'],
  },
  {
    id: 'ice_brine_sprinklers',
    mode: 'ice',
    name: 'Bridge FAST Nozzles',
    shortLabel: 'FAST Nozzles',
    modelName: 'Automated Fixed Anti-Icing Flush',
    category: 'infrastructure',
    buttonLabel: 'Trigger FAST Spray',
    durationSec: 4.2,
    stages: ['Pop-Up Nozzles Armed', 'Potassium Acetate Mist', 'Black Ice Gone'],
  },
  {
    id: 'ice_solar_melt',
    mode: 'ice',
    name: 'Zenith Glaze Thaw',
    shortLabel: 'Solar Glaze Melt',
    modelName: 'High-Altitude UV Absorption Thaw',
    category: 'natural',
    buttonLabel: 'Trigger Solar Melt',
    durationSec: 4.5,
    stages: ['UV Index Rising', 'Meltwater Fracturing', 'Evaporated Clean'],
  },

  // ==================== LEAVES (10) ====================
  {
    id: 'leaves_elgin_pelican',
    mode: 'leaves',
    name: 'Elgin Pelican Sweeper',
    shortLabel: 'Elgin Pelican',
    modelName: 'Elgin Pelican 3-Wheel Mechanical Sweeper',
    category: 'vehicle',
    buttonLabel: 'Dispatch Elgin Sweeper',
    durationSec: 4.6,
    stages: ['Gutter Brooms Spinning', 'Main Hopper Conveyor', 'Curbline Spotless'],
  },
  {
    id: 'leaves_freightliner_vac',
    mode: 'leaves',
    name: 'Freightliner ODB Leaf Vac',
    shortLabel: 'ODB Leaf Vac',
    modelName: 'Freightliner M2 ODB Extreme Vac',
    category: 'vehicle',
    buttonLabel: 'Deploy Leaf Vacuum',
    durationSec: 4.8,
    stages: ['24-Inch Hose Snorkel', 'Impeller Suction Full', 'Box Truck Loaded'],
  },
  {
    id: 'leaves_john_deere_tractor',
    mode: 'leaves',
    name: 'John Deere 5075E Vac',
    shortLabel: 'Deere 5075E',
    modelName: 'John Deere 5075E + Mulch Wagon',
    category: 'vehicle',
    buttonLabel: 'Deploy Deere Tractor',
    durationSec: 4.9,
    stages: ['PTO Impeller Engaged', 'Mulching Into Wagon', 'Turf Swept Clean'],
  },
  {
    id: 'leaves_bobcat_sweeper',
    mode: 'leaves',
    name: 'Bobcat S650 Angle Broom',
    shortLabel: 'Bobcat S650',
    modelName: 'Bobcat S650 Skid-Steer Sweeper',
    category: 'vehicle',
    buttonLabel: 'Run Bobcat Broom',
    durationSec: 4.5,
    stages: ['Hydraulic Broom Angled', 'Windrowing Leaf Bank', 'Curb Clear'],
  },
  {
    id: 'leaves_billy_goat_blower',
    mode: 'leaves',
    name: 'Billy Goat Hurricane',
    shortLabel: 'Hurricane Blower',
    modelName: 'Billy Goat Force F18 Wheeled Blower',
    category: 'machinery',
    buttonLabel: 'Fire Hurricane Blower',
    durationSec: 4.3,
    stages: ['165MPH Jet Nozzles', 'Lofting Saturated Pile', 'Basin Blown Clear'],
  },
  {
    id: 'leaves_chipper_mulcher',
    mode: 'leaves',
    name: 'Ford F-450 + Vermeer Rig',
    shortLabel: 'Vermeer Mulcher',
    modelName: 'Ford F-450 Arborist + Vermeer BC1500',
    category: 'vehicle',
    buttonLabel: 'Deploy Chipper Rig',
    durationSec: 4.9,
    stages: ['Feed Rollers Spinning', 'Shredding Leaf & Twig', 'Mulch Chute Clear'],
  },
  {
    id: 'leaves_wooden_rakes',
    mode: 'leaves',
    name: 'Synchronized Rake Tines',
    shortLabel: 'Rake Sweep',
    modelName: 'Ganged Curved Bamboo Fan Rakes',
    category: 'machinery',
    buttonLabel: 'Sweep Leaf Rakes',
    durationSec: 4.2,
    stages: ['Tines Combing Pile', 'Gathering Clean Windrow', 'Pavement Clear'],
  },
  {
    id: 'leaves_dust_devil',
    mode: 'leaves',
    name: 'Autumn Whirlwind Vortex',
    shortLabel: 'Leaf Vortex',
    modelName: 'Convective Shear Dust-Devil Funnel',
    category: 'natural',
    buttonLabel: 'Unleash Leaf Vortex',
    durationSec: 4.4,
    stages: ['Spinning Updraft Core', 'Leaves Spiraling Skyward', 'Calm Clear Ground'],
  },
  {
    id: 'leaves_crosswind_gust',
    mode: 'leaves',
    name: 'Cold-Front Crosswind',
    shortLabel: 'Crosswind Gale',
    modelName: '45MPH Downslope Gust Front',
    category: 'natural',
    buttonLabel: 'Send Gust Front',
    durationSec: 4.0,
    stages: ['Barometer Dropping', 'Foliage Vaulting Offscreen', 'Quiet Basin'],
  },
  {
    id: 'leaves_compost_hearth',
    mode: 'leaves',
    name: 'Controlled Ember Sweep',
    shortLabel: 'Ember Sweep',
    modelName: 'Contained Agricultural Burn Line',
    category: 'thermal',
    buttonLabel: 'Ignite Burn Line',
    durationSec: 4.5,
    stages: ['Spark Arrestor Set', 'Slow Amber Ash Sweep', 'Char Cooled Clear'],
  },

  // ==================== MIST (10) ====================
  {
    id: 'mist_freightliner_fan',
    mode: 'mist',
    name: 'Freightliner Tempest Fan',
    shortLabel: 'Tempest Fan Truck',
    modelName: 'Freightliner M2 Turbine Air-Knife',
    category: 'vehicle',
    buttonLabel: 'Deploy Fan Truck',
    durationSec: 4.5,
    stages: ['Air-Knife Louvers Open', 'Shearing Marine Fog', 'Visibility Restored'],
  },
  {
    id: 'mist_heli_downwash',
    mode: 'mist',
    name: 'Bell 412 Rotor Downwash',
    shortLabel: 'Bell 412 Heli',
    modelName: 'Bell 412EP Utility Helicopter',
    category: 'vehicle',
    buttonLabel: 'Fly Helicopter Pass',
    durationSec: 4.7,
    stages: ['Low Hover Ingress', 'Downwash Vortex Mixing', 'Fog Bank Punched Open'],
  },
  {
    id: 'mist_airport_fido',
    mode: 'mist',
    name: 'FIDO Runway Burners',
    shortLabel: 'FIDO Burners',
    modelName: 'Thermal Fog Investigation Dispersal',
    category: 'infrastructure',
    buttonLabel: 'Ignite FIDO Burners',
    durationSec: 4.4,
    stages: ['Manifolds Pressurized', 'Linear Flame Buoyancy', 'Dewpoint Exceeded'],
  },
  {
    id: 'mist_wind_turbines',
    mode: 'mist',
    name: 'Micro-Turbine Curtain',
    shortLabel: 'Air Turbines',
    modelName: 'Inline Cross-Curb Axial Blowers',
    category: 'machinery',
    buttonLabel: 'Spin Micro-Turbines',
    durationSec: 4.2,
    stages: ['Axial Fans Ramping', 'Dry Upper Air Mixing', 'Basin Clear'],
  },
  {
    id: 'mist_electrostatic_precip',
    mode: 'mist',
    name: 'Corona Fog Harvester',
    shortLabel: 'Corona Mesh',
    modelName: 'High-Voltage Electrostatic Precipitator',
    category: 'infrastructure',
    buttonLabel: 'Charge Corona Grid',
    durationSec: 4.4,
    stages: ['24kV Corona Charged', 'Droplets Coalescing', 'Clean Clear Air'],
  },
  {
    id: 'mist_acoustic_horn',
    mode: 'mist',
    name: 'Acoustic Coagulation',
    shortLabel: 'Acoustic Horn',
    modelName: 'Infrasonic Fog-Drop Coagulator',
    category: 'machinery',
    buttonLabel: 'Sound Acoustic Horn',
    durationSec: 4.3,
    stages: ['Resonator Pulsing', 'Droplets Settling Fast', 'Air Transparent'],
  },
  {
    id: 'mist_hygroscopic_flare',
    mode: 'mist',
    name: 'Hygroscopic Salt Flares',
    shortLabel: 'Salt Flares',
    modelName: 'Potassium Chloride Cloud-Seeding',
    category: 'machinery',
    buttonLabel: 'Fire Seeding Flares',
    durationSec: 4.5,
    stages: ['Flares Launched', 'Hygroscopic Nucleation', 'Mist Condensed Out'],
  },
  {
    id: 'mist_solar_burnoff',
    mode: 'mist',
    name: 'Golden Morning Burn-Off',
    shortLabel: 'Sun Burn-Off',
    modelName: 'Crepuscular Solar Boundary Warming',
    category: 'natural',
    buttonLabel: 'Start Sun Burn-Off',
    durationSec: 4.3,
    stages: ['Golden Rays Piercing', 'Inversion Lifting', 'Crisp Clear View'],
  },
  {
    id: 'mist_katabatic_breeze',
    mode: 'mist',
    name: 'Offshore Katabatic',
    shortLabel: 'Katabatic Breeze',
    modelName: 'Dry Canyon Drainage Wind',
    category: 'natural',
    buttonLabel: 'Send Dry Breeze',
    durationSec: 4.1,
    stages: ['Cool Dry Inflow', 'Advecting Marine Bank', 'Horizon Crisp'],
  },
  {
    id: 'mist_vortex_intake',
    mode: 'mist',
    name: 'Sub-Curb Air Scrubbers',
    shortLabel: 'Scrubber Vents',
    modelName: 'High-CFM Dehumidifying Floor Intakes',
    category: 'infrastructure',
    buttonLabel: 'Engage Air Scrubbers',
    durationSec: 4.2,
    stages: ['Intake Louvers Open', 'Dehumidifying Mist', 'Air Dry & Clear'],
  },
];

const METHOD_MAP = new Map<ClearingMethodId, ClearingMethodSpec>(
  CLEARING_METHODS.map((m) => [m.id, m]),
);

const BY_MODE: Record<ClearableBasinMode, readonly ClearingMethodSpec[]> = {
  snow: CLEARING_METHODS.filter((m) => m.mode === 'snow'),
  water: CLEARING_METHODS.filter((m) => m.mode === 'water'),
  ice: CLEARING_METHODS.filter((m) => m.mode === 'ice'),
  leaves: CLEARING_METHODS.filter((m) => m.mode === 'leaves'),
  mist: CLEARING_METHODS.filter((m) => m.mode === 'mist'),
};

export function getClearingMethodsForMode(mode: ClearableBasinMode | 'dry'): readonly ClearingMethodSpec[] {
  return BY_MODE[mode === 'dry' ? 'snow' : mode];
}

export function getClearingMethodById(id: string | null | undefined): ClearingMethodSpec | undefined {
  if (!id) return undefined;
  return METHOD_MAP.get(id as ClearingMethodId);
}

export function isValidClearingMethodId(v: unknown): v is ClearingMethodId {
  return typeof v === 'string' && METHOD_MAP.has(v as ClearingMethodId);
}
