/**
 * Instances, raid bosses and server-wide events that aren't handed out as quests. Same shape as
 * lib/swgQuestScripted.js. `t` puts a line under the page's Type filter.
 */
const DAILY = 'Once a day, resets 06:00 server time; you can go back into the same run until its hour is up';
const mustafar = (L) => ({ p: 'mustafar', src: 'mustafar', nfs: 1, t: 'instance', rep: 'yes', lock: DAILY, ...L });
module.exports = [
  mustafar({ id: 'raid-sher-kar', n: 'Raid: Sher Kar', g: 'The door to Sher Kar’s lair', pos: [-2017, 4197], file: 'mustafar/trials/sher_kar_cave', req: 'The syringe, the first time only', note: 'Up to 20 players, one hour. Going in once with the syringe opens the lair to you for good. In the server files this was read from, only the poison gland has a known source: nothing there drops the other two pieces. In the fight: every player inside loses 600 Health as the fight starts and every 32 seconds after, wherever they stand; armor, toughness and food don’t reduce it. About 5 seconds in, and every 80 seconds after, she deals double damage for 15 seconds, with a warning 5 seconds before.', q: [
    ['Getting in', [['Collect the three warmly glowing pieces. The poison gland drops from Sher Kar’s consort ({som_sherkar_consort}), near -3081, 5354; she returns 3 to 5½ hours after a kill'], ['Combine them in the Mustafar cube', ['An omniglobular syringe']], ['Carry the syringe to the lair and enter']]],
    ['The lair', [['Get past her brood: 2 × {som_sherkar_praetorian}, {som_sherkar_karling} and {som_sherkar_symbiot}'], ['Kill {som_sherkar}', ['Loot from her corpse: a malevolent weapon, an obsidian sword or a cube piece', 'Badge: Slayer of the Sher Kar']]]],
  ] }),
  mustafar({ id: 'instance-working-factory', n: 'Instance: Working Droid Factory', g: 'The factory entrance', pos: [515, 1991], file: 'mustafar/trials/working_droid_factory', req: 'On or past the droid army’s third chapter (Mustafar story arc)', note: 'Up to 20 players, one hour.', q: [
    ['Floor by floor', [['Kill {som_working_hk_58_aurek} and {som_working_hk_58_besh} within moments of each other, or the first comes back'], ['Kill {som_working_devistator}; use an inhibitor rod from the storage room to stop it repairing itself'], ['Kill {som_working_master_droid_engineer}, then {som_working_super_repair_droid} built from its parts'], ['Destroy the {som_working_hand_of_doom} droids before they set off the radioactive pile, then kill {som_working_doom_bringer}', ['Badge: Destroyer of Doombringer']]]],
  ] }),
  mustafar({ id: 'instance-decrepit-factory', n: 'Instance: Decrepit Droid Factory', g: 'The factory entrance', pos: [515, 1991], file: 'mustafar/trials/decrepit_droid_factory', req: 'On or past chapter two of the Mustafar story arc', note: 'Up to 20 players, one hour.', q: [
    ['The way down', [['Use the terminal in the entry hall'], ['Read the six-digit code off three data terminals and enter it within 20 seconds'], ['Cover both security scanners, then use the trap room’s controller'], ['Kill {som_decrepit_colonel_or5} in the burning room'], ['Wake and kill {som_decrepit_guardian}', ['Badge: Droid Factory Stalker']]]],
  ] }),
  mustafar({ id: 'instance-old-republic', n: 'Instance: Old Republic Facility', g: 'The facility entrance', pos: [-768, 6078], file: 'mustafar/trials/old_republic_facility', req: 'On a quest that leads there (story arc, Epo Qetora’s history or the shard)', note: 'Up to 20 players, one hour. Each step opens the room the next one is in.', q: [
    ['Bring the facility back', [['Turn the power on'], ['Find the access card in the storage chest and use it on Room 2-QC'], ['Read the security code off the journal screen and use it on Room 2-VN'], ['Override the security station'], ['Start the ventilation, then open the stuck vents'], ['Take a command core from the box of parts and install it in the main computer'], ['Reboot the computers']]],
  ] }),
  mustafar({ id: 'instance-uplink', n: 'Instance: Uplink Cave', g: 'The cave bunker', pos: [-3601, 3486], file: 'mustafar/trials/uplink_cave', req: 'On or past the uplink step of the Mustafar story arc', note: 'Up to 8 players, one hour.', q: [
    ['The uplink', [['Protect the relay droid until all 11 relays stand; destroying a nest stops its beetles but lets out {som_link_lava_beetle_soldier}'], ['Kill {som_link_lava_beetle_foreman} and its 4 × {som_link_lava_beetle_defender}', ['Badge: Kubaza Bane']]]],
  ] }),
  mustafar({ id: 'instance-valley', n: 'Instance: Valley Battlefield', g: 'The Mustafar story arc', file: 'mustafar/trials/valley_battlefield', req: 'On or past the droid army’s third chapter (Mustafar story arc)', note: 'Up to 8 players, one hour. If the army breaks through the upper gate, the day’s run is lost.', q: [
    ['The Battle of Koseyet', [['Hold the camp against 11 waves, one every 2½ minutes: {som_battlefield_droid_soldier} behind {som_battlefield_droid_squad_leader}'], ['Kill {som_battlefield_commander}, who comes with wave 10 and 6 × {som_battlefield_elite_guard}'], ['Clear what’s left of the army', ['Badge: Hero of the Battle of Koseyet']]]],
  ] }),
  mustafar({ id: 'instance-volcano', n: 'Instance: Volcano Battlefield', g: 'The Mustafar story arc', file: 'mustafar/trials/volcano_battlefield', req: 'On or past the last step of the Mustafar story arc', note: 'Up to 8 players, one hour.', q: [
    ['Six stations', [['Kill {som_volcano_one_taskmaster} and the Sustainers healing it'], ['Kill {som_volcano_two_ak_prime} and 4 × {som_volcano_two_hk77}'], ['Kill {som_volcano_three_forward_commander} and the 15 droids it raises again'], ['Kill {som_volcano_four_cym_prototype}'], ['Kill {som_volcano_five_boss_septipod}; at half health, kill six of her brood to break her shield'], ['Destroy 14 droids, then kill {som_volcano_final_hk47}', ['Badge: Champion of Mustafar']]]],
  ] }),
  mustafar({ id: 'instance-crystal-cave', n: 'Instance: Lair of the Crystal', g: 'The entrance stone', pos: [-2696, 6077], file: 'mustafar/trials/obiwan_finale', req: 'On the last steps of “Obi-Wan and the crystal”', note: 'Solo, 30 minutes.', q: [
    ['The crystal', [['Walk up to the crystal'], ['Fight off the mercenaries, then {som_kenobi_dark_jedi_boss}, twice'], ['Destroy the crystal or keep it', ['A relic from Obi-Wan and a badge, different for each ending']]]],
  ] }),
  { id: 'dungeon-geonosian', n: 'Dungeon: the Geonosian lab', p: 'yavin4', src: 'classic', t: 'instance', rep: 'yes', lock: 'The acklay returns 2 hours after it’s killed', g: 'The lab entrance', pos: [-6440, -388], file: 'dungeon/geonosian_lab', note: 'Not a private copy: everyone on the server shares it.', q: [
    ['The lab', [['Go down through the lab; the locked doors take codes'], ['Kill {acklay} at the bottom, then get out before the gas from the broken tank reaches you', ['Loot from the acklay']]]],
  ] },
  { id: 'event-world-boss', n: 'Event: world boss', p: null, src: 'classic', nfs: 1, t: 'event', rep: 'yes', lock: 'A new boss appears 6 to 24 hours after the last one', g: 'Announced to the whole galaxy and by mail', file: 'world_boss_arena', note: 'It appears on Corellia, Naboo, Tatooine, Dathomir, Yavin 4, Talus, Rori or Endor, and leaves after 4 hours if nobody is fighting it. About 3 in 10 are PvP versions.', q: [
    ['One of six bosses', [['Go to the announced coordinates'], ['Kill the boss: {fire_breathing_spider_queen}, {vilen}, {colossal_vexed_acklay}, {vicious_enhanced_piket}, {enraged_ancient_gorax} or {tal_awaud}', ['An item from that boss’s own loot for everyone who fought it', 'Force rank XP for ranked Jedi, on PvP bosses'], { low: 1 }]]],
  ] },
  { id: 'event-kessel', n: 'Event: Deep Space flagship and the Kessel surge', p: null, src: 'classic', t: ['event', 'space'], rep: 'yes', lock: 'Deep Space resets 3 minutes after a flagship dies; Kessel can surge again after 15 minutes', g: 'Nobody: it starts when a flagship is destroyed', at: 'Deep Space', file: 'space/spawning/space_heavy1_spawner.lua', req: '30,000 prestige for each jump into Deep Space', note: 'Not a quest: there’s no giver, journal entry or reward of its own, and anyone in Kessel gets to use it. The way to Deep Space and Kessel is through the stations at Dantooine, Endor and Dathomir; Kessel costs nothing.', q: [
    ['Deep Space', [['In Deep Space: destroy the Imperial Star Destroyer or the Rebel Freedom Station', null, { space: 1 }]]],
    ['Kessel', [['In Kessel space: hunt the losing side’s loot ships, which arrive over the next few minutes along with ships attacking them', ['Loot from the Kessel loot ships'], { space: 1 }]]],
  ] },
];
