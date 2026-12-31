/**
 * Quests on the base-game planets whose steps are written out in screenplays rather than kept as
 * data, so they're described here by hand from those scripts. {mob_id} in a step is replaced by the
 * creature's name and level from the server's templates, and counts towards the line's CLVL.
 * Fields as in lib/swgQuestLines.js; `ps` lists every planet the line can be started on, and each
 * quest is [name, [[step, rewards], …], extras].
 */
const lines = [
  { id: 'darndroid', n: 'Shuttle Crash and Black Sun Plots (C-3TC)', p: 'naboo', g: 'C-3TC', pos: [4723, -4935], at: 'Moenia', file: 'tasks/darndroid', rep: 'no', q: [
    ['Shuttle Crash', [['Go to the Moenia starport'], ['Speak with Selan Ellison'], ['Speak with Amarent Loren on Corellia, and bribe her (1,000 credits) or intimidate her (costs 50 Imperial faction)'], ['Find the crashed ship at -2380, 2031 on Talus; guarded by {black_sun_minion}, {black_sun_smuggler} and {black_sun_initiate}'], ['Speak with Valance Serth', ['3,000 credits', '1,000 combat XP', '50 townsperson faction', 'Blue rug adhesive']]]],
    ['Black Sun Plots', [['Find the Black Sun staging area at 5353, 5632 on Talus'], ['Kill {black_sun_minion}'], ['Kill 5 × {black_sun_smuggler}'], ['Kill 8 × {black_sun_initiate}'], ['Return to Valance Serth'], ['In space over Corellia: destroy the Black Sun transport', null, { space: 1 }], ['Wipe C-3TC’s memory for Valance', ['1,000 credits', '1,000 combat XP', '50 townsperson faction', 'Droid head schematic']]]],
  ] },
  { id: 'defector-rebel', n: 'Bring information to the Rebel base', p: 'corellia', g: 'Jom Irimore', pos: [-5520, -2631], at: 'Coronet', file: 'tasks/defector_quests', fac: 'rebel', rep: 'yes', note: 'You have 20 minutes from speaking with the defector.', q: [
    ['The Imperial defector', [['Find the Imperial defector at -4296, 3801'], ['Attacked by 5 × {mercenary_hireling_imp}'], ['Attacked by 4 × {mercenary_hireling_imp}'], ['Attacked by 8 × {mercenary_hireling_imp}'], ['Bring the codephrase to Teslo Tendoora at -6485, 6017', ['5,000 credits', '100 Rebel faction (−100 Imperial)']]]],
  ] },
  { id: 'defector-imperial', n: 'Bring information to the Emperor’s Retreat', p: 'naboo', g: 'Jaek Vercet', file: 'tasks/defector_quests', fac: 'imperial', rep: 'yes', note: 'You have 20 minutes from speaking with the informant.', q: [
    ['The Rebel informant', [['Find the Rebel informant outside Moenia at 4653, -4412'], ['Attacked by 5 × {mercenary_hireling_reb}'], ['Attacked by 4 × {mercenary_hireling_reb}'], ['Attacked by 8 × {mercenary_hireling_reb}'], ['Bring the codephrase to Lt. Allard Lissara at 2415, -3948', ['5,000 credits', '100 Imperial faction (−100 Rebel)']]]],
  ] },
  { id: 'enough-imperial', n: 'Enough!! (Imperial)', p: 'talus', g: 'Ceth Laike', pos: [-2178, 2273], file: 'tasks/enough', fac: 'imperial', req: 'Pilot for the last step', q: [
    ['Enough!!', [['Search the crash site at -2449, 3843'], ['Attacked by 5 × {binayre_scalawag}'], ['Return to Ceth Laike', ['1,000 credits', '25 Imperial faction']], ['Kill 15 Binayre pirates, such as {binayre_pirate}', null, { any: 1 }], ['Kill Flails on Corellia, such as {flail_cutthroat}, for 10 × Flail Symbol (75% each)', null, { any: 1 }], ['Return to Ceth Laike'], ['In space: destroy the Binayre target', null, { space: 1 }], ['Return to Ceth Laike', ['5,000 credits', '100 Imperial faction']]]],
  ] },
  { id: 'enough-rebel', n: 'Enough!! (Rebel)', p: 'corellia', g: 'Acun Solari', file: 'tasks/enough', fac: 'rebel', req: 'Pilot for the last step', q: [
    ['Enough!!', [['Search the crash site at -5463, -930'], ['Attacked by 4 × {flail_enforcer}'], ['Return to Acun Solari', ['1,000 credits', '25 Rebel faction']], ['Kill 15 Flails, such as {flail_cutthroat}', null, { any: 1 }], ['Kill Binayre pirates on Talus, such as {binayre_pirate}, for 10 × Binayre Mark (75% each)', null, { any: 1 }], ['Return to Acun Solari'], ['In space: destroy the Hidden Daggers target', null, { space: 1 }], ['Return to Acun Solari', ['5,000 credits', '100 Rebel faction']]]],
  ] },
  { id: 'safety-measures', n: 'Safety Measures', p: 'tatooine', g: 'Gerak Vurtimis', pos: [-1254, -3617], at: 'Bestine', file: 'tasks/safety_measures', rep: 'no', q: [
    ['Worrts', [['Kill 10 × {worrt}'], ['Return to Gerak Vurtimis', ['500 credits', '250 combat XP']]]],
    ['Rills', [['Kill 10 × {rill}'], ['Return to Gerak Vurtimis', ['500 credits', '250 combat XP']]]],
    ['Stolen goods', [['Kill {brigand} for 12 × Crate of Stolen Goods'], ['Return to Gerak Vurtimis', ['750 credits', '500 combat XP', 'Pistol speed skill buff']]]],
    ['The datapad', [['Kill {brigand} for an Encrypted Datapad (20% each)'], ['Return to Gerak Vurtimis', ['1,000 credits', '750 combat XP']]]],
    ['The brigand leader', [['Kill {brigand_leader} at 1500, -2000, guarded by 2 × {brigand_assassin}'], ['Return to Gerak Vurtimis', ['2,500 credits', '750 combat XP', 'Pistol speed skill buff']]]],
  ] },
  { id: 'hero-of-tatooine', n: 'Hero of Tatooine', p: 'tatooine', g: 'The hermit', at: 'Squill cave', file: 'tasks/hero_of_tatooine', rep: 'no', note: 'The four marks can be earned in any order.', q: [
    ['Mark of Courage', [['Find and kill {wild_bladeback_boar} in the hills around -600, 4900', ['Mark of Courage', 'Badge']]]],
    ['Mark of Altruism', [['Speak with the farmer wandering near 2500, 1400'], ['Lead his wife and daughter out of the cave', ['Mark of Altruism', 'Badge']]]],
    ['Mark of Intellect', [['Find the bounty hunter outside a city and work out which of the two smugglers is lying', ['Mark of Intellect', 'Badge']]]],
    ['Mark of Honor', [['Find the pirate leader ({hero_of_tat_pirate_leader}) near 5500, -4900'], ['Go to the ranch house and deal with the pirates ({fugitive}) holding the rancher’s wife', ['Mark of Honor', 'Badge']]]],
    ['The hermit', [['Bring all four marks to the hermit', ['Ring: Mark of the Hero', 'Badge: Hero of Tatooine']]]],
  ] },
  { id: 'ris-armor', n: 'RIS armor', p: 'dantooine', g: 'Mol Nimai', pos: [-6805, 6022], file: 'tasks/dantooine/ris_armor_quest.lua', rep: 'no', req: 'Master Armorsmith; 50,000 credits in cash', q: [
    ['RIS armor', [['Pay 50,000 credits', ['Schematic: RIS armor segment']], ['Craft a RIS armor segment and bring it to Mol Nimai', ['Schematic: RIS armor layer']], ['Craft a RIS armor layer and bring it', ['Schematic: RIS boots']], ['Craft RIS boots and bring them', ['Schematics for the rest of the RIS armor: biceps, bracers, chest plate, gloves, helmet and leggings']]]],
  ] },
  { id: 'bark-mites', n: 'Bark Mite Samples', p: 'rori', g: 'Risha Sinan', pos: [5335, 5637], at: 'Restuss', file: 'tasks/rori/risha_sinan.lua', rep: 'no', note: 'The credits are paid as each kind of sample is finished.', q: [
    ['Bark Mite Samples', [['Go to the giant bark mite cave at 3572, 5424'], ['Kill {mutant_bark_mite_queen} for a sample', ['2,000 credits'], { any: 1 }], ['Kill {mutant_bark_mite_soldier} for a sample', ['2,000 credits'], { any: 1 }], ['Kill {giant_mutant_bark_mite} for 3 samples', ['1,500 credits'], { any: 1 }], ['Kill {mutant_bark_mite_worker} for 3 samples', ['1,200 credits'], { any: 1 }], ['Kill {mutant_bark_mite_hatchling} for 5 samples', ['1,000 credits'], { any: 1 }], ['Return to Risha Sinan', ['Bubble tank schematic or a pistol accuracy skill buff']]]],
  ] },
  { id: 'syren', n: 'Secrets of the Syren', p: 'corellia', ps: ['corellia', 'naboo', 'tatooine'], g: 'Veega Madish (Rebel), Tyla Jinn (neutral) or Jevan Monsul (Imperial)', at: 'Coronet, Theed or Bestine', file: 'events/syren', q: [
    ['Man Down!', [['Go to the crash site at 0, 2012 on Rori and search it'], ['Return to whoever sent you'], ['Speak with Doctor Vang on Rori'], ['Go to Moxxar Krieg at 3292, -4542 on Tatooine; you’re too late'], ['Return to whoever sent you']]],
    ['More than You Bargained For', [['Speak with Kaila Min on Rori'], ['Go to -2970, 947 on Rori'], ['Attacked by 6 × {black_sun_initiate}'], ['Attacked by 5 × {black_sun_smuggler}'], ['Attacked by 3 × {black_sun_minion}'], ['Go to 4846, -1084 on Rori'], ['Speak with Tovar Blackmoor', ['5,000 credits', 'Shisa schematic', '100 Imperial or Rebel faction for your side']], ['Return to whoever sent you']]],
  ] },
  { id: 'coa2-imperial', n: 'Cries of Alderaan, act 2 (Imperial)', p: 'naboo', ps: ['naboo', 'rori', 'tatooine'], g: 'An Imperial coordinator', file: 'events/coa/coa2Screenplay.lua', fac: 'imperial', rep: 'no', note: 'Coordinators stand on Naboo, Rori and Tatooine; commanders on Dantooine, Dathomir, Endor, Lok and Yavin 4.', q: [
    ['Vacca’s allegiance', [['Find the Imperial informant, then return to the coordinator'], ['Stop the Rebel slicer ({coa2_imperial_slicer}, with {coa2_imperial_slicer_gang}) and take the encoded message'], ['Return to the coordinator with it'], ['Decode the disk with an old Imperial decoder and deliver it to the Imperial commander', ['250 Imperial faction']], ['Destroy the Drall camp ({coa2_drall_guard} and {coa2_drall_scientist})', ['500 Imperial faction', 'Badge: Cries of Alderaan, act 2']]]],
  ] },
  { id: 'coa2-rebel', n: 'Cries of Alderaan, act 2 (Rebel)', p: 'corellia', ps: ['corellia', 'talus', 'tatooine'], g: 'A Rebel coordinator', file: 'events/coa/coa2Screenplay.lua', fac: 'rebel', rep: 'no', note: 'Coordinators stand on Corellia, Talus and Tatooine; commanders on Dantooine, Dathomir, Endor, Lok and Yavin 4.', q: [
    ['Vacca’s allegiance', [['Find Skimmer’s friend, who gives you an encoded disk, then return to the coordinator'], ['Check that Lyda Skims is alive; {coa2_lyda_thug} are after her'], ['Return to the coordinator'], ['Decode the disk with an old Imperial decoder and deliver it to the Rebel commander', ['250 Rebel faction']], ['Take the pass-key from {coa2_relay_captain}, get past {coa2_relay_guard} and send the message from the relay station', ['500 Rebel faction', 'Badge: Cries of Alderaan, act 2']]]],
  ] },
  { id: 'coa3', n: 'Cries of Alderaan, final chapter', p: 'corellia', ps: ['corellia', 'talus', 'tatooine', 'naboo', 'rori'], g: 'An Imperial or Rebel coordinator', file: 'events/coa/coa3Screenplay.lua', req: 'Imperial or Rebel', rep: 'no', q: [
    ['The information officer', [['Speak with the information officer, then return to the coordinator']]],
    ['The lookout', [['Find the lookout and answer their questions']]],
    ['The caravan', [['Find the caravan leader and repair the broken grav unit']]],
    ['The flora warehouse', [['Speak with the tactical officer'], ['Clear the warehouse: {coa3_warehouse_captain}, {coa3_warehouse_guard} and {coa3_warehouse_thug}'], ['Take the Alderaanian flora, destroy the warehouse and return']]],
    ['The facility', [['Speak with Princess Leia (Rebel) or General Veers (Imperial)'], ['Defend or destroy the facility; you have 20 minutes', ['750 faction', 'Badge: Cries of Alderaan: Final Chapter']]]],
  ] },
  { id: 'warren', t: ['ground', 'instance'], n: 'The Warren', p: 'dantooine', g: 'O’Evitt Piboi', pos: [-558, -3736], file: 'dungeon/warren', rep: 'no', q: [
    ['Compassion', [['Get the entry passkey from O’Evitt Piboi'], ['Find the farewell letter inside the Warren; {teraud_loyalist} guard the place'], ['Give the letter to Mirla', ['Badge: Warren Compassion']]]],
    ['The evidence', [['Download the evidence from the four terminals, and the encryption key; Colonel Teraud ({bors_teraud}) is in the control center'], ['Bring it to Captain Heff on Naboo', ['Badge: Warren Hero', '500 Imperial faction']]]],
  ] },
  { id: 'dwb-imperial', t: ['ground', 'instance'], n: 'Death Watch bunker: the Overlord’s blood', p: 'tatooine', g: 'Commander D’krn', at: 'Bestine', pos: [-1158, -3526], file: 'dungeon/death_watch_bunker', fac: 'imperial', rep: 'no', q: [
    ['The blood sample', [['Go to the Death Watch bunker on Endor, at -4681, 4325'], ['Kill {death_watch_overlord} for a sample of his blood'], ['Bring the sample back', ['500 Imperial faction']]]],
  ] },
  { id: 'dwb-rebel', t: ['ground', 'instance'], n: 'Death Watch bunker: the kidnapped scientist', p: 'corellia', g: 'Lutin Nightstalker', pos: [-214, -4445], file: 'dungeon/death_watch_bunker', fac: 'rebel', rep: 'no', q: [
    ['The scientist', [['Go to the Death Watch bunker on Endor, at -4681, 4325'], ['Find the scientist inside', ['487 credits']], ['Return to Lutin Nightstalker', ['30 Rebel faction']]]],
  ] },
  { id: 'dwb-mine', t: ['ground', 'instance'], n: 'Death Watch bunker: the mine', p: 'endor', g: 'The foreman', at: 'Death Watch bunker', pos: [-4681, 4325], file: 'dungeon/death_watch_bunker', rep: 'partly', q: [
    ['The drill battery', [['Get the medicine from the medical droid upstairs and give it to Haldo, the crazed miner, who hands over the drill battery'], ['Have the workshop droid clean the battery'], ['Bring it to the foreman', ['Ore from the mining drill']]]],
    ['The vents', [['Ask the technician to release the vent droid, and keep it alive while it repairs the ventilation', ['Opens the way deeper into the mine']]]],
  ] },
  { id: 'crowd-pleaser', n: 'Crowd pleaser (the theater manager)', p: 'naboo', ps: ['naboo', 'corellia', 'tatooine', 'rori', 'talus'], g: 'Theater manager', at: 'Most cities with a theater', file: 'tasks/misc/theater_manager.lua', rep: 'partly', lock: '24 hours before retrying a failed step', req: 'Entertainer', note: 'There’s one series for dancers and one for musicians.', q: [
    ['Audition', [['Pass the audition in front of the judges', ['500 credits']]]],
    ['Three shows', [['Talk 10 people into coming'], ['Perform the first show', ['1,000 credits']], ['Talk 20 people into coming'], ['Perform the second show', ['1,500 credits']], ['Talk 30 people into coming'], ['Perform the final show', ['2,000 credits', 'Scroll that teaches a dance or a song']]]],
  ] },
  { id: 'crafting-contracts', n: 'Crafting contracts', p: 'tatooine', ps: ['tatooine', 'corellia', 'naboo', 'dantooine', 'rori', 'talus', 'endor', 'dathomir', 'lok'], g: 'Any crafting contractor', at: 'Most cities', file: 'tasks/misc/crafting_contractor.lua', rep: 'yes', req: 'A crafting profession', q: [
    ['A contract', [['Pick a profession you have and a difficulty; you’re asked for 5–10 of one item'], ['Craft them and put them in the contract crate'], ['Return the crate', ['3, 5 or 7 credits per item (easy, challenging, difficult)', 'Crafting XP for each item']]]],
  ] },
  { id: 'helper-droid', n: 'Helper droid tasks', p: null, g: 'Your helper droid', at: 'Anywhere', file: 'themepark/helper_droid', rep: 'no', req: 'New characters', note: 'One series for each starting profession: brawler, marksman, scout, medic, artisan and entertainer.', q: [
    ['Profession tasks', [['Use the droid and do the 5 or 6 tasks for your profession', ['100 credits and 50 profession XP for the first', 'More for some of the later ones']]]],
  ] },
  { id: 'bestine-election', n: 'The Bestine election', p: 'tatooine', g: 'Sean Trenwell or Victor Visalis', at: 'Bestine', file: 'events/bestine_election', rep: 'yes', lock: 'One reward per election; an election runs 30 days, then 30 days in office', q: [
    ['The campaign', [['Pick a candidate and gather evidence for them, or against their rival, around Bestine'], ['Bring the evidence to your candidate and vote', ['One of: rug, Imperial banner, statue or badge necklace']]]],
    ['Sean Trenwell in office', [['Find the history disk and decide who gets it']], { alt: 1 }],
    ['Victor Visalis in office', [['Hunt Tuskens such as {tusken_executioner} for the things he asks for']], { alt: 1 }],
  ] },
  { id: 'nym-park', n: 'Nym’s theme park', p: 'lok', g: 'Jinkins', at: 'Nym’s stronghold', pos: [478, 4768], file: 'themepark/nym', req: 'Nym faction', rep: 'no', note: 'Choster (519, 5058), Sergeant Moore (479, 5031) and Berema the gambler (496, 5092) in the stronghold’s cantina know more about each place.', q: [
    ['Jinkins', [['Go to the pirate cave at -3027, -681; the hacker inside opens the locked area if you answer him right'], ['Take the memory chip from the droid there; the cave is held by {sulfur_lake_pirate_cutthroat}, {sulfur_lake_pirate_lieutenant} and others'], ['Bring the chip to Jinkins']]],
    ['Kole', [['Get the filtered gas from the gas mine at 6467, 3885, past {enraged_miner}'], ['Bring it to Kole']]],
    ['Nym', [['Go to the Imperial research facility at 902, -4193, held by {mercenary_aggro} and {droideka}'], ['Take the hard drive from the computer', null, { any: 1 }], ['Take the control unit from the crate', null, { any: 1 }], ['Bring both to Nym', ['Badge', 'Nym’s slugthrower carbine']]]],
  ] },
  { id: 'librarian', n: 'The librarian’s trivia', p: 'naboo', g: 'The librarian', at: 'Theed', file: 'tasks/naboo/librarian.lua', rep: 'yes', note: 'The badge comes once.', q: [
    ['Trivia', [['Answer 20 questions in a row correctly', ['Badge']]]],
  ] },
  { id: 'emperors-access', t: 'space', n: 'Access to the Emperor’s Retreat', p: 'naboo', g: 'Naboo space station', at: 'In space', file: 'space/squadrons/NabooEmperorsAccessQuestScreenplay.lua', fac: 'imperial', rep: 'no', req: 'Imperial pilot, tier 1 finished', q: [
    ['Six missions', [['In space over Naboo: defend an Imperial freighter from a Rebel wing', null, { space: 1 }], ['In space over Yavin 4: take a ship to the drop point through Rebel attacks', null, { space: 1 }], ['In space over Yavin 4: fly the patrol', null, { space: 1 }], ['In space over Yavin 4: fight off three surprise attacks', null, { space: 1 }], ['Speak with the guard at the door of the Emperor’s Retreat', ['10,000 credits', 'Entry to the Emperor’s Retreat']]]],
  ] },
  { id: 'jabba-access', t: 'space', n: 'Access to Jabba’s palace', p: 'tatooine', g: 'Tatooine space station', at: 'In space', file: 'space/squadrons/TatooineJabbaAccessQuestScreenplay.lua', rep: 'no', req: 'Smuggler squadron pilot', q: [
    ['Four missions', [['In space over Tatooine: rescue a Hutt transport from an Imperial attack', null, { space: 1 }], ['In space over Yavin 4: take a freighter to the drop point through attacks', null, { space: 1 }], ['In space over Yavin 4: fight the battle that follows; you go on whether you win or lose', null, { space: 1 }], ['In space over Yavin 4: destroy the target', null, { space: 1 }], ['Speak with the guard at the door of Jabba’s palace', ['10,000 credits', 'Entry to Jabba’s palace']]]],
  ] },
  { id: 'nova-orion', n: 'New player tasks on Nova Orion station', p: null, g: 'The profession trainers', at: 'Nova Orion station', nfs: 1, file: 'nova_orion_station (custom scripts)', rep: 'no', req: 'New characters', q: [
    ['Station task (one per profession)', [['Brawler: defeat 4 × {starter_pirate_scoundrel}. Marksman: defeat 4 × {starter_pirate_raider}. Scout: kill 3 × {starter_mynock} and harvest them. Artisan, medic and entertainer have tasks of their own'], ['Return to your trainer', ['Profession XP']]]],
    ['On the surface', [['Travel to Tatooine, Naboo or Corellia'], ['Brawler and marksman: 3 kills. Scout: 20 hides. Medic: heal 3 players. Artisan: sample 50 units. Entertainer: 10 flourishes'], ['Return to your trainer']]],
  ] },
  { id: 'village', n: 'Aurilia, the Force-sensitive village', p: 'dathomir', g: 'The villagers', at: 'Aurilia', pos: [5291, -4038], file: 'village', rep: 'partly', lock: 'Each of the four phases lasts 3 weeks', req: 'Force sensitive (glowing)', note: 'Each quest unlocks a branch of Force-sensitive skills. You can finish one per phase, so it takes several rounds to unlock them all.', q: [
    ['Phase 1', [['Sarguillo: 20 patrols past {sith_shadow_mercenary} and weaker', ['After 10: Combat Prowess, Ranged Accuracy'], { any: 1 }], ['Sivarra: cure the sick villagers', ['Heightened Senses, Persuasion'], { any: 1 }], ['Whip: rescue 5 prisoners', ['Enhanced Reflexes, Survival', 'Sculpture'], { any: 1 }], ['Quharek: the crafting puzzle', null, { any: 1 }]]],
    ['Phase 2', [['Whip: fetch what the Sith Shadows took', ['Enhanced Reflexes, Vehicle Control', 'Buff item'], { any: 1 }], ['Dageerin: raids on the Sith Shadows', ['Combat Prowess, Melee Speed', 'Melee speed powerup'], { any: 1 }], ['The surveyor: surveys', ['Heightened Senses, Surveying'], { any: 1 }], ['Quharek: craft parts for the village defenses', ['Crafting Mastery, Technique'], { any: 1 }]]],
    ['Phase 3', [['Sarguillo: counterstrike on a Sith Shadow camp', ['Combat Prowess, Melee Accuracy', 'Color crystal'], { any: 1 }], ['Dageerin: more raids on the Sith Shadows', ['Enhanced Reflexes, Ranged Defense', 'Ranged defense skill buff'], { any: 1 }], ['The surveyor: surveys', ['Heightened Senses, Luck'], { any: 1 }], ['Quharek: craft parts for the village shields', ['Crafting Mastery, Experimentation'], { any: 1 }]]],
    ['Phase 4', [['Sarguillo: kill 50 × {sith_shadow_outlaw} and 25 × {sith_shadow_pirate}', ['Combat Prowess, Ranged Speed', 'Sculpture'], { any: 1 }], ['Sarguillo: the same again', ['Enhanced Reflexes, Melee Defense'], { any: 1 }], ['Sivarra: heal the defenders', ['Heightened Senses, Healing', 'Bacta tank'], { any: 1 }], ['Chief engineer: repair the computer core', ['Crafting Mastery, Repair', 'Sculpture'], { any: 1 }]]],
    ['Leaving the village', [['Fight {mellichae} at his camp', ['Cybernetic arm or dark Jedi medallion', 'Opens the Padawan trials']]]],
  ] },
];

// ---------- the Corellian corvette: nine people send you, on three kinds of mission ----------
const PLANET_POS = {
  bronell: ['Bronell', 'tatooine', 'Jabba’s palace', null, 'assassinate', null, '500 credits'], bruce: ['Bruce McBrain', 'tatooine', 'Jabba’s palace', null, 'destroy', null, '487 credits'], yondalla: ['Yondalla', 'tatooine', 'Mos Eisley', null, 'rescue', null, '500 credits'],
  darkstone: ['Colonel Darkstone', 'tatooine', null, [-5313, 2662], 'rescue', 'imperial', '100 Imperial faction'], sabol: ['Lt. Sabol', 'tatooine', 'Bestine', [-1292, -3539], 'assassinate', 'imperial', '100 Imperial faction'], velso: ['Lt. Velso', 'naboo', 'Emperor’s Retreat', null, 'destroy', 'imperial', '100 Imperial faction'],
  crowley: ['Crowley', 'corellia', null, [-3405, 3093], 'destroy', 'rebel', '100 Rebel faction'], pashna: ['Pashna', 'corellia', null, [6773, -5698], 'assassinate', 'rebel', '100 Rebel faction'], tallon: ['Adar Tallon', 'corellia', 'Coronet', [-5448, -2675], 'rescue', 'rebel', '100 Rebel faction'],
};
const GOAL = { assassinate: 'Kill the target aboard', destroy: 'Destroy the corvette', rescue: 'Rescue the prisoner' };
for (const [id, [who, p, at, pos, goal, fac, pay]] of Object.entries(PLANET_POS)) {
  lines.push({ id: 'corvette-' + id, n: `Corellian corvette: ${goal} (${who})`, p, g: who, ...(at ? { at } : {}), ...(pos ? { pos } : {}), ...(fac ? { fac } : {}), rep: 'yes', t: 'instance', file: 'dungeon/corellian_corvette', note: 'The corvette is a group instance; once aboard you have an hour.', q: [
    ['The intelligence', [['Search the hideouts on Talus, Naboo and Lok for the right document'], [`Bring what you find to ${who}`, [pay + ' for each wrong document you turn in', 'A ticket to the corvette']]]],
    ['The corvette', [['Take the shuttle to the corvette'], [`${GOAL[goal]}; toughest there: {rebel_super_battle_droid}`, ['Badge the first time']], [`Return to ${who}`, ['Schematic: AV-21 landspeeder']]]],
  ] });
}

module.exports = lines;
