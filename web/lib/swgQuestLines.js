/**
 * How the quests in the quest tables join up into quest lines, in the order they're done.
 * The tables hold single quests; which one follows which is only in the server's conversations.
 * Everything else (steps, levels, rewards, who gives it, repeatability) is read from the source by
 * lib/swgQuests.js, and the import lists any live quest that is missing here.
 *
 *   n      name            p      planet it starts on
 *   q      quests in order: 'id', or ['id', 'id'] when only one of them is done,
 *          or 'space:<mission>' for a mission from the space scripts
 *   g      who or what starts it, when that isn't the first quest's giver
 *   at     where, when it isn't the giver's own spot
 *   rep    'yes' / 'partly' / 'no', only where the conversations don't settle it
 *   lock   lockout, in words      fac  side needed      req  what's needed first
 *   foes   opponents the tables don't name; instances { quest id: [name, boss] } is the same for an instance
 *   final  the quest whose reward counts as the line's final one, when it isn't the last
 *   named  creature names to look up, one per quest       wager  credits staked
 *   note   anything else worth knowing    also  rewards the tables don't hold: { quest id: [text] }
 */
const FOREST = 'Dead Forest';
const DAILY_COPY = 'Instances: one copy a day, resets 06:00 server time';

module.exports = [
  // ---------- Kashyyyk: Kachirho ----------
  { id: 'camo-kit', n: 'Kashyyyk camouflage kit', p: 'kashyyyk', q: ['ep3_achonnko_camo_kit'], rep: 'no', req: 'Ranger (Movement III), comprehend Shyriiwook', also: { ep3_achonnko_camo_kit: ['Schematic: Kashyyyk Camouflage Kit'] } },
  { id: 'rryatt-trail', n: 'Rryatt Trail mastery', p: 'kashyyyk', q: ['ep3_rryatt_trail_mastery'], req: 'Comprehend Shyriiwook', note: 'Speak with the trail guide at the end of each level. Each level you finish becomes a place Achonnko can take you.', also: { ep3_rryatt_trail_mastery: ['Travel to Rryatt Trail levels 2–5 from Achonnko'] } },
  { id: 'rrwii-root', n: 'Rrwii root for Cheyerooto', p: 'kashyyyk', q: ['ep3_cheyerooto_5_rrwii_root'] },
  { id: 'chatooks-son', n: 'The missing son', p: 'kashyyyk', q: ['ep3_kachirho_missing_son'], also: {} },
  { id: 'survey-data', n: 'Lost survey data', p: 'kashyyyk', q: ['ep3_kachirho_survey_data'] },
  { id: 'destroyed-camp', n: 'The destroyed camp', p: 'kashyyyk', q: ['ep3_kachirho_destroyed_camp'], g: 'Radio at the destroyed research camp', also: { ep3_kachirho_destroyed_camp: ['10,000 credits', 'Jawa ion pistol'] } },
  { id: 'varactyl-bounty', n: 'Varactyl bounty', p: 'kashyyyk', q: ['ep3_kachirho_varactyl_hunt'] },
  { id: 'col-gurnst', n: 'Colonel Gurnst’s Wookiee hunt', p: 'kashyyyk', q: ['ep3_kachirho_kill_wke'] },
  { id: 'sera-lunch', n: 'Lunch for Sera', p: 'kashyyyk', q: ['ep3_rroow_sera_package_deliver'] },
  { id: 'sera-wookiees', n: 'Sera and the mad Wookiees', p: 'kashyyyk', q: ['ep3_sera_10_wookiee_teeth', 'ep3_sera_wrhisch_liver'], rep: 'no' },
  { id: 'jessk-bounty', n: 'Bounty: Jessk', p: 'kashyyyk', q: ['ep3_stren_jessk_bounty_tien', 'ep3_stren_jessk_bounty'], rep: 'no', req: 'Not an overt Rebel' },
  { id: 'dorn-bounty', n: 'Bounty: Dorn Nareusu', p: 'kashyyyk', q: ['ep3_stren_dorn_bounty_belga', 'space:assassinate_ep3_stren_dorn_lackey'], rep: 'no', req: 'Pilot; not an overt Rebel' },
  { id: 'zhailaut-radio', n: 'The Trandoshan radio', p: 'kashyyyk', q: ['ep3_zhailaut_recover_trando_radio'], note: 'Has to be finished before Kymayrr will talk about the slavers.' },
  { id: 'mining-guild', n: 'Work for the mining outfit', p: 'kashyyyk', q: ['ep3_mining_quest_1', 'space:patrol_corellia_mining_quest_2', 'ep3_mining_quest_4'], req: 'Pilot', note: 'The later jobs need space mining, which the server doesn’t have yet, so the line can’t be finished past Thom Steele’s patrol.', also: { ep3_mining_quest_4: [] } },
  { id: 'ikvizi', n: 'Clone relics: the imprisoned Geonosian', p: 'kashyyyk', q: ['ep3_clone_relics_imprisoned_geonosian_1', 'ep3_clone_relics_imprisoned_geonosian_2', 'ep3_clone_relics_imprisoned_geonosian_3'] },

  // ---------- Kashyyyk: the slavers ----------
  { id: 'slavers', t: ['ground', 'instance'], n: 'Kymayrr, Gursan and the Blackscale slavers', p: 'kashyyyk', q: ['ep3_kymayrr_rescue_rroot', 'space:space_battle_ep3_slaver_rhosk_space_battle', 'space:assassinate_ep3_slaver_trando_reinforcement_intercept', 'ep3_gursan_slay_hsskas', 'ep3_slaver_gursan_entry_quest', 'ep3_slave_camp_control_room_access', 'ep3_kymayrr_send_cyssc_signal', 'space:space_battle_ep3_slaver_khrask_space_battle'], req: 'Finished “The Trandoshan radio”; pilot', also: { 'space:space_battle_ep3_slaver_khrask_space_battle': ['Badge: Wookiee Rage', 'Wookiee freedom medallion'] } },
  { id: 'cyssc-again', n: 'Lord Cyssc, again', p: 'kashyyyk', q: ['space:space_battle_ep3_slaver_khrask_space_battle_alt'], g: 'Gursan Bryes', rep: 'yes', lock: 'Once a day, resets 08:00 server time', req: 'Finished “Kymayrr, Gursan and the Blackscale slavers”; pilot', also: { 'space:space_battle_ep3_slaver_khrask_space_battle_alt': ['One of four ship weapons: Ionic Pulse Weapon, Vengeance Ion Cannon, Incom “Trandoshan Special” Repeater Cannon or Heavy Ionic Pulse Weapon'] } },

  // ---------- Kashyyyk: the Trandoshans ----------
  { id: 'zssik', t: ['ground', 'instance'], n: 'The Zssik clan and the Avatar Platform', p: 'kashyyyk', q: ['space:escort_ep3_trando_boshaz_zssik_01', 'ep3_trando_boshaz_zssik_02', 'ep3_trando_boshaz_transfer', 'ep3_trando_dakar_zssik_03', 'ep3_trando_mololium_zssik_goto', 'space:inspect_ep3_trando_mosolium_zssik_04', 'ep3_trando_mosolium_zssik_05', 'ep3_trando_mosolium_transfer', 'ep3_trando_orooroo_zssik_08', 'ep3_trando_harwakokok_zssik_09', 'ep3_trando_orooroo_transfer', 'ep3_trando_hssissk_zssik_10', 'ep3_avatar_security_01', 'ep3_avatar_techhall08', 'ep3_avatar_boss_taunt', 'ep3_avatar_self_destruct'], req: 'Pilot', note: 'The last quest is done aboard the Avatar Platform, where the platform’s own passcard and self-destruct quests are picked up along the way. A session there lasts four hours.', final: 'ep3_trando_hssissk_zssik_10', also: { ep3_trando_hssissk_zssik_10: ['Trandoshan Scale of Honor medallion'], ep3_avatar_self_destruct: ['Badge for destroying the platform'] } },
  { id: 'avatar-prisoners', t: ['ground', 'instance'], n: 'Prisoners of the Avatar Platform', p: 'kashyyyk', q: ['ep3_avatar_wke_prisoner_01', 'ep3_avatar_wke_prisoner_02', 'ep3_avatar_wke_prisoner_03', 'ep3_avatar_wke_prisoner_04', 'ep3_avatar_wke_prisoner_05'], g: 'The Wookiees in the platform’s cells', at: 'Avatar Platform jail', req: 'On the platform (Zssik clan line, Valmont or Dr. Price)', rep: 'no', also: { ep3_avatar_wke_prisoner_01: ['1,500 credits', 'Wookiee pistol'], ep3_avatar_wke_prisoner_02: ['1,000 credits', 'Bowcaster carbine'], ep3_avatar_wke_prisoner_03: ['7,500 credits', 'Bowcaster pistol'], ep3_avatar_wke_prisoner_04: ['2,000 credits', 'Ion stunner'], ep3_avatar_wke_prisoner_05: ['25,000 credits', 'Trandoshan hunter rifle'] }, note: 'Free a prisoner and you’re given the combination to the lockbox holding their things. The quests can be done in any order.' },
  { id: 'valmont', t: ['ground', 'instance'], n: 'Valmont’s errand on the Avatar Platform', p: 'kashyyyk', q: ['ep3_avatar_return'], req: 'Finished “The Zssik clan and the Avatar Platform”; pilot' },
  { id: 'imperial-avatar', t: ['ground', 'instance'], n: 'Dr. Price and Commander Richards', p: 'kashyyyk', q: ['ep3_imp_drprice', 'ep3_imp_cmd_richards'], fac: 'imperial', req: 'Pilot (for the Avatar Platform)' },
  { id: 'borantok', n: 'Borantok’s bodies', p: 'kashyyyk', q: ['ep3_trando_borantok_01', 'ep3_trando_borantok_02'], rep: 'no' },
  { id: 'olima', n: 'Uller livers for Olima Grunc', p: 'kashyyyk', q: ['ep3_trando_olima_grunc'] },
  { id: 'ssiksik', n: 'Holding off the Wookiees', p: 'kashyyyk', q: ['ep3_trando_ssiksik'] },
  { id: 'tempal', n: 'Tempal Buncho’s runaways', p: 'kashyyyk', q: ['ep3_trando_tempal_buncho'] },
  { id: 'ysith', n: 'Ysith and Myssith', p: 'kashyyyk', q: ['ep3_trando_ysith'] },
  { id: 'fezrik', n: 'Fezrik’s smuggling run', p: 'kashyyyk', q: ['space:delivery_no_pickup_ep3_trando_fezrik_01'], req: 'Pilot', rep: 'no' },
  { id: 'lesnorr', n: 'Lesnorr’s convoy', p: 'kashyyyk', q: ['space:convoy_ep3_trando_lesnorr'], req: 'Pilot', rep: 'no' },
  { id: 'mssikss', n: 'Slave collars for Mssikss', p: 'kashyyyk', q: ['space:recovery_ep3_trando_mssikss'], req: 'Pilot', rep: 'no' },

  // ---------- Kashyyyk: Etyyy ----------
  { id: 'chrilooc', n: 'Getting into Etyyy: Chrilooc’s way', p: 'kashyyyk', q: ['ep3_hunt_chrilooc_seek_rodians', 'space:recovery_ep3_hunting_chrilooc_medical_supplies', 'ep3_hunt_chrilooc_seek_rodians_02', 'ep3_hunt_chrilooc_seek_johnson'], req: 'Pilot for the space leg' },
  { id: 'kerssoc-entry', n: 'Getting into Etyyy: Kerssoc’s jobs', p: 'kashyyyk', q: ['space:delivery_no_pickup_ep3_hunting_kerssoc_smuggle_goods', 'ep3_hunt_kerssoc_enter_etyyy'], req: 'Pilot' },
  { id: 'kerssoc-hunts', n: 'Kerssoc’s pelts and poachers', p: 'kashyyyk', q: ['ep3_hunt_kerssoc_bantha_pelts', 'ep3_hunt_kerssoc_kill_chiss_poachers'] },
  { id: 'manfred', n: 'Manfred and the Chiss poachers', p: 'kashyyyk', q: ['ep3_hunt_manfred_steal_chiss_goods', 'ep3_hunt_manfred_collect_enhancements', 'ep3_hunt_manfred_kill_chiss_leader'], req: 'Access to Etyyy' },
  { id: 'tripp', n: 'Tripp Rar’s mouf hunts', p: 'kashyyyk', q: ['ep3_hunt_tripp_collect_mouf_pelts', 'ep3_hunt_tripp_collect_mouf_incisors'], req: 'Access to Etyyy' },
  { id: 'ziven', n: 'Ziven Tissak’s webweaver hunts', p: 'kashyyyk', q: ['ep3_hunt_ziven_collect_webweaver_fangs', 'ep3_hunt_ziven_collect_webweaver_eyes'], req: 'Access to Etyyy' },
  { id: 'ziven-pilot', n: 'Ziven against Sordaan’s freighter', p: 'kashyyyk', q: ['space:assassinate_ep3_hunting_ziven_vs_sordaans_freighter_01', 'space:rescue_ep3_hunting_ziven_fordans_ship'], req: 'Pilot, access to Etyyy', rep: 'no' },
  { id: 'banol', n: 'Banol Starkiller’s flights', p: 'kashyyyk', q: ['space:assassinate_ep3_hunting_banol_destroy_tripps_goods', 'space:recovery_ep3_hunting_banol_capture_fordan'], req: 'Pilot, access to Etyyy', rep: 'no' },
  { id: 'tripp-pilot', n: 'Protect Tripp’s shipment', p: 'kashyyyk', q: ['space:escort_ep3_hunting_tripp_protect_shipment'], req: 'Pilot, access to Etyyy', rep: 'no' },
  { id: 'tuwezz', n: 'Tuwezz Vol’s uller hunts', p: 'kashyyyk', q: ['ep3_hunt_tuwezz_kill_diseased_ullers', 'ep3_hunt_tuwezz_collect_uller_horns'], req: 'Access to Etyyy' },
  { id: 'ehartt', n: 'Walluga claws for Ehartt', p: 'kashyyyk', q: ['ep3_hunt_ehartt_collect_walluga_claws', 'ep3_hunt_sordaan_seek_sordaan'], req: 'Access to Etyyy' },
  { id: 'bet-uller', t: ['ground', 'instance'], n: 'Sordaan’s wager: ullers', p: 'kashyyyk', q: ['ep3_hunt_sordaan_uller_bet', 'ep3_hunt_sordaan_uller_bet_won', 'ep3_hunt_sordaan_seek_harroom', 'ep3_hunt_harroom_uller_reward'], g: 'Sordaan Xris', at: 'Etyyy hunting grounds', wager: 2000, note: 'Win within 20 minutes and Sordaan pays double your stake, every time. Harroom’s weapon is only for your first win.', also: { ep3_hunt_sordaan_uller_bet_won: ['4,000 credits'] } },
  { id: 'bet-walluga', t: ['ground', 'instance'], n: 'Sordaan’s wager: wallugas', p: 'kashyyyk', q: ['ep3_hunt_sordaan_walluga_bet', 'ep3_hunt_sordaan_walluga_bet_won', 'ep3_hunt_harroom_walluga_reward'], g: 'Sordaan Xris', at: 'Etyyy hunting grounds', wager: 5000, note: 'Win within 20 minutes and Sordaan pays double your stake, every time. Harroom’s weapon is only for your first win.', also: { ep3_hunt_sordaan_walluga_bet_won: ['10,000 credits'] } },
  { id: 'bet-mouf', t: ['ground', 'instance'], n: 'Sordaan’s wager: moufs', p: 'kashyyyk', q: ['ep3_hunt_sordaan_mouf_bet', 'ep3_hunt_sordaan_mouf_bet_won', 'ep3_hunt_harroom_mouf_reward'], g: 'Sordaan Xris', at: 'Etyyy hunting grounds', wager: 10000, note: 'Win within 20 minutes and Sordaan pays double your stake, every time. Harroom’s weapon is only for your first win.', also: { ep3_hunt_sordaan_mouf_bet_won: ['20,000 credits'] } },
  { id: 'bet-webweaver', t: ['ground', 'instance'], n: 'Sordaan’s wager: webweavers', p: 'kashyyyk', q: ['ep3_hunt_sordaan_webweaver_bet', 'ep3_hunt_sordaan_webweaver_bet_won', 'ep3_hunt_harroom_webweaver_reward'], g: 'Sordaan Xris', at: 'Etyyy hunting grounds', wager: 25000, note: 'Win within 20 minutes and Sordaan pays double your stake, every time. Harroom’s weapon is only for your first win.', also: { ep3_hunt_sordaan_webweaver_bet_won: ['50,000 credits', 'Rodian safari medallion'] } },
  { id: 'named-beasts', n: 'The six named beasts of Etyyy', p: 'kashyyyk', q: ['ep3_hunt_loot_brightclaw_killed', 'ep3_hunt_loot_greyclimber_killed', 'ep3_hunt_loot_paleclaw_killed', 'ep3_hunt_loot_silkthrower_killed', 'ep3_hunt_loot_spiketop_killed', 'ep3_hunt_loot_stoneleg_killed', 'ep3_hunt_loot_completed_all'], g: 'A trophy dropped by each named beast', at: 'Etyyy hunting grounds', req: 'Access to Etyyy', rep: 'no', named: ['brightclaw', 'greyclimber', 'paleclaw', 'silkthrower', 'spiketop', 'stoneleg'], note: 'Kill a named beast, use the part it drops, and take it to the matching hunter. The six can be done in any order; the trophy comes after all of them.', also: { ep3_hunt_loot_completed_all: ['Badge: Hunting Excellence'] } },
  { id: 'brody', n: 'Mada’s brother and Johnson Smith', p: 'kashyyyk', q: ['ep3_hunt_mada_johnson_to_wrelaac', 'ep3_hunt_wrelaac_proof_of_mada', 'ep3_hunt_wrelaac_to_chrilooc', 'ep3_hunt_johnson_help_kara', 'space:delivery_no_pickup_ep3_hunting_kara_poacher_delivery_01', 'ep3_hunt_johnson_retrieve_ryoos_stash', 'ep3_hunt_johnson_brody_johnson', 'ep3_hunt_johnson_seek_kint', 'ep3_hunt_vritol_reward_mount'], rep: 'no', req: 'Pilot for Kara’s deliveries' },
  { id: 'kkorrwrot', t: ['ground', 'instance'], n: 'The kkorrwrot of Hracca Glade', p: 'kashyyyk', q: ['ep3_hunt_hracca_kkorrwrot_hunt'], rep: 'yes', req: 'Sent by Johnson Smith (Mada’s brother line)', note: 'The kkorrwrot only appears once the 39 Chiss poachers in the glade are dead.', also: { ep3_hunt_hracca_kkorrwrot_hunt: ['Badge: Kkorrwrot'] } },

  // ---------- Kashyyyk: Rryatt Trail ----------
  { id: 'krepauk', n: 'Krepauk’s hunts on the Rryatt Trail', p: 'kashyyyk', q: ['ep3_rryatt_krepauk_kill_walluga_smashers', 'ep3_rryatt_krepauk_defeat_exjedi', 'ep3_rryatt_krepauk_cleanse_feral_wookiees', 'ep3_rryatt_krepauk_kill_elite_minstyngar', 'ep3_rryatt_krepauk_defeat_katarn'], also: { ep3_rryatt_krepauk_defeat_katarn: ['Badge: Katarn'] } },
  { id: 'tressk', n: 'Tressk’s poachers on the Rryatt Trail', p: 'kashyyyk', q: ['ep3_rryatt_tressk_kill_lost_rodian_hunters', 'ep3_rryatt_tressk_kill_deep_woods_poachers', 'ep3_rryatt_tressk_kill_gotal_hunters'] },
  { id: 'carl', n: 'Carl’s surrogate hunter', p: 'kashyyyk', q: ['ep3_carl_surrogate_hunter_v2'] },

  // ---------- Kashyyyk: Dead Forest ----------
  { id: 'kerritamba', t: ['ground', 'instance'], n: 'Chief Kerritamba and the Great Tree', p: 'kashyyyk', at: FOREST, rep: 'no', q: ['ep3_forest_kerritamba_epic_1', 'ep3_forest_kerritamba_epic_2', 'ep3_forest_kerritamba_epic_3', 'ep3_forest_kerritamba_epic_4', 'ep3_forest_kerritamba_epic_5', 'ep3_forest_kerritamba_epic_6', 'ep3_arena_challenge', 'ep3_forest_wirartu_epic_1', 'ep3_forest_wirartu_epic_3', 'ep3_forest_kerritamba_epic_7'], req: 'Comprehend Shyriiwook', note: 'After the arena you decide whether Wirartu lives. Sparing him ends here with Kerritamba; killing him leads to the outcasts instead.', also: { ep3_forest_kerritamba_epic_7: ['Badge: Kerritamba', 'Badge: Arena Champion'] } },
  { id: 'dahlia', n: 'Dahlia and the outcasts', p: 'kashyyyk', at: FOREST, rep: 'no', q: ['ep3_forest_wirartu_epic_2', 'ep3_forest_outcast_contact', 'ep3_forest_kerritamba_assassin', 'ep3_forest_dahlia_epic_1', 'ep3_forest_dahlia_epic_2', 'ep3_forest_dahlia_epic_3', 'ep3_forest_dahlia_epic_4'], req: 'Turned on Wirartu in the arena (Kerritamba line)', also: { ep3_forest_dahlia_epic_4: ['Badge: Outcast story'] } },
  { id: 'ardon', n: 'Ardon’s fight with the outcasts', p: 'kashyyyk', at: FOREST, q: ['ep3_forest_ardon_quest_1', 'ep3_forest_ardon_quest_2', 'ep3_forest_ardon_assassin'], req: 'Kerritamba’s side' },
  { id: 'athnalu', n: 'Athnalu’s ingredients', p: 'kashyyyk', at: FOREST, q: ['ep3_forest_athnalu_quest_1', 'ep3_forest_athnalu_quest_2'] },
  { id: 'perusta', n: 'Perusta’s errands', p: 'kashyyyk', at: FOREST, q: ['ep3_forest_perusta_quest_1', 'ep3_forest_perusta_quest_2'] },
  { id: 'meust', n: 'Meust’s errands', p: 'kashyyyk', at: FOREST, q: ['ep3_forest_meust_quest_1', 'ep3_forest_meust_quest_2', 'ep3_forest_meust_quest_3'] },
  { id: 'cryl', n: 'Cryl’s mixture', p: 'kashyyyk', at: FOREST, q: ['ep3_forest_cryl_quest_1', 'ep3_forest_cryl_quest_2'], req: 'The outcasts’ side' },
  { id: 'aveso', n: 'Aveso’s supplies', p: 'kashyyyk', at: FOREST, q: ['ep3_forest_aveso_quest_1', 'ep3_forest_aveso_quest_2', 'ep3_forest_outcast_assassin_2'], req: 'The outcasts’ side' },
  { id: 'rhiek', n: 'Rhiek’s poisons', p: 'kashyyyk', at: FOREST, q: ['ep3_forest_rhiek_quest_1', 'ep3_forest_rhiek_quest_2', 'ep3_forest_rhiek_quest_3'], req: 'Finished “Aveso’s supplies”' },

  // ---------- Kashyyyk: Myyydril caverns ----------
  { id: 'myyydril', n: 'The Myyydril caverns', p: 'kashyyyk', q: ['ep3_myyydril_kivvaaa_talkto_1', 'ep3_myyydril_kallaarac_retrieve_1', 'ep3_myyydril_kallaarac_talkto_2', 'ep3_myyydril_talaoree_destroy_1', 'ep3_myyydril_talaoree_talkto_3', 'ep3_myyydril_kirirr_gather_1', 'ep3_myyydril_kirrir_talkto_4', 'ep3_myyydril_nawika_escort_1', 'ep3_myyydril_nawika_talkto_5', 'ep3_myyydril_kallaarac_destroy_2', 'ep3_myyydril_kallaarac_destroy_3'] },
  { id: 'yraka', n: 'Yraka Nes', p: 'kashyyyk', q: ['ep3_myyydril_yraka_destroyloot_1', 'ep3_myyydril_yraka_retrieve_2', 'ep3_myyydril_yraka_retrieve_3', 'ep3_myyydril_yraka_epic_1', 'ep3_myyydril_yraka_talkto_6'] },
  { id: 'kinesworthy', n: 'Kinesworthy and NK-3', p: 'kashyyyk', q: ['ep3_myyydril_kinesworthy_epic_1', 'ep3_myyydril_kinesworthy_epic_2', 'ep3_myyydril_kinesworthy_epic_3'] },
  { id: 'necrosis', t: ['ground', 'instance'], n: 'N-K Necrosis', p: 'kashyyyk', q: ['ep3_myyydril_lorn_retrieve_6', 'ep3_myyydril_lorn_talkto'], rep: 'yes', lock: '30 minutes between attempts', foes: ['general_grievous'], also: { ep3_myyydril_lorn_talkto: ['Badge: Grievous'] }, note: 'Lorn’s crystal opens the way to N-K Necrosis.' },
  { id: 'isdan', n: 'Smooth rocks for Isdan', p: 'kashyyyk', q: ['ep3_myyydril_isdan_retrieve_5'] },
  { id: 'pers', n: 'Pers’s weapons', p: 'kashyyyk', q: ['ep3_myyydril_pers_retrieve_4'], req: 'Smuggler' },
  { id: 'treesh', n: 'Treesh’s crystal knives', p: 'kashyyyk', q: ['ep3_myyydril_treesh_craft_1'], req: 'Weaponsmith', also: { ep3_myyydril_treesh_craft_1: ['Schematic: Nak’tra Crystal Knife'] } },
  { id: 'rensalla', n: 'Rensalla’s runestone', p: 'kashyyyk', q: ['ep3_myyydril_rensalla_1'], g: 'Runestone dropped by urnsoris', at: 'Myyydril caverns', rep: 'no' },

  // ---------- Clone relics that start elsewhere ----------
  { id: 'qakkee', n: 'Clone relics: Qakkee’s hunts', p: 'tatooine', at: 'Bestine cantina', q: ['ep3_clone_relics_hunter_qakkee_1', 'ep3_clone_relics_hunter_qakkee_2', 'ep3_clone_relics_hunter_qakkee_3', 'ep3_clone_relics_hunter_qakkee_4', 'ep3_clone_relics_hunter_qakkee_5'], rep: 'no', note: 'The voritor hunt is timed.' },
  { id: 'boba-fett', n: 'Clone relics: working for Boba Fett', p: 'tatooine', at: 'Jabba’s palace', g: 'Boba Fett', q: ['ep3_clone_relics_boba_fett_1', 'space:recovery_ep3_clone_relics_boba_fett_2', 'ep3_clone_relics_boba_fett_4', 'ep3_clone_relics_boba_fett_5', 'ep3_clone_relics_boba_fett_6', 'ep3_clone_relics_boba_fett_7'], rep: 'no', req: 'Pilot' },
  { id: 'mort', n: 'Clone relics: Mort, the old clone trooper', p: 'talus', at: 'Dearic cantina', q: ['ep3_clone_relics_clone_trooper_mort_1', ['ep3_clone_relics_clone_trooper_mort_imperial', 'ep3_clone_relics_clone_trooper_mort_neutral', 'ep3_clone_relics_clone_trooper_mort_rebel']], rep: 'no', also: { ep3_clone_relics_clone_trooper_mort_imperial: ['Katarn armor'], ep3_clone_relics_clone_trooper_mort_neutral: ['Katarn armor'], ep3_clone_relics_clone_trooper_mort_rebel: ['Katarn armor'] } },
  { id: 'nym-starmap', n: 'Clone relics: Nym’s starmap', p: 'rori', at: 'Crash site west of Narmle', g: 'Box at the crash site', q: ['ep3_clone_relics_nym_starmap_1', 'ep3_clone_relics_nym_starmap_2', 'ep3_clone_relics_nym_starmap_3', 'ep3_clone_relics_nym_starmap_4'], rep: 'yes', lock: 'Once a day, resets 08:00 server time', req: 'Level 30' },
  { id: 'jedi-starfighter', n: 'Clone relics: the Jedi starfighter', p: 'dathomir', at: 'Destroyed Rebel base', g: 'Rebel datapad on a Bith’s body', q: ['ep3_clone_relics_jedi_starfighter_1', 'ep3_clone_relics_jedi_starfighter_2', 'ep3_clone_relics_jedi_starfighter_3', 'ep3_clone_relics_jedi_starfighter_4', 'space:space_battle_ep3_clone_relics_jedi_starfighter_4'], final: 'ep3_clone_relics_jedi_starfighter_4', fac: 'imperial', rep: 'no', req: 'Pilot for the last battles', note: 'If the AT-ST is lost on the way, report back to Krieg to try again.' },
  { id: 'queen-kylantha', n: 'Clone relics: Queen Kylantha’s informants', p: 'naboo', at: 'Theed palace', q: ['ep3_clone_relics_queen_1', 'ep3_clone_relics_queen_2', 'space:space_battle_ep3_clone_relics_queen_3'], fac: 'rebel', rep: 'no', req: 'Pilot' },

  // ---------- Mustafar: the story arc ----------
  { id: 'mustafar-story', n: 'Mustafar story arc: the droid army', p: 'mustafar', q: ['som_story_arc_prelude_01', 'som_story_arc_prelude_02', 'som_story_arc_prelude_03', 'som_story_arc_chapter_one_01', 'som_story_arc_chapter_one_02', 'som_story_arc_chapter_one_03', 'som_story_arc_chapter_two_01', 'som_story_arc_chapter_three_01', 'som_story_arc_chapter_three_03'], lock: DAILY_COPY, rep: 'no', instances: { som_story_arc_chapter_one_03: ['Uplink Cave', 'som_link_lava_beetle_foreman'], som_story_arc_chapter_two_01: ['Decrepit Droid Factory', 'som_decrepit_guardian'], som_story_arc_chapter_three_01: ['Working Droid Factory', 'som_working_devistator'], som_story_arc_chapter_three_03: ['Volcano Battlefield', 'som_volcano_final_hk47'] }, note: 'The story is done once, but you can go back into the instances it opens, one copy of each a day.' },

  // ---------- Mustafar: Obi-Wan ----------
  { id: 'obi-wan', n: 'Obi-Wan and the crystal', p: 'mustafar', q: ['som_kenobi_main_quest_1', ['som_kenobi_main_quest_spared', 'som_kenobi_main_quest_killed'], ['som_kenobi_main_quest_3', 'som_kenobi_main_quest_3_b']], lock: DAILY_COPY, rep: 'no', req: 'Finished all nine of: Collector’s business, Cursed shard, Hidden treasure, Epo Qetora’s history, Moral choice, Reunite the shard, Good samaritan, Serpent shard, Symbiosis', note: 'Ends in the Lair of the Crystal, a solo instance. The two paths depend on whether you spare or kill the hermit.', g: 'Obi-Wan Kenobi', also: { som_kenobi_main_quest_3: ['Badge and a crystal, different for each ending'], som_kenobi_main_quest_3_b: ['Badge and a crystal, different for each ending'] } },
  { id: 'collectors', n: 'Collector’s business', p: 'mustafar', q: ['som_kenobi_collectors_business_1'], rep: 'no' },
  { id: 'cursed-shard', n: 'The cursed shard', p: 'mustafar', q: ['som_kenobi_cursed_shard_1', 'som_kenobi_cursed_shard_2'], rep: 'no', req: '1,000 credits for the shard' },
  { id: 'hidden-treasure', n: 'Hidden treasure', p: 'mustafar', q: ['som_kenobi_hidden_treasure_1', 'som_kenobi_hidden_treasure_2'], g: 'Plaque', rep: 'no' },
  { id: 'historian', n: 'Epo Qetora’s history', p: 'mustafar', q: [['som_kenobi_historian_1', 'som_kenobi_historian_smuggler'], 'som_kenobi_historian_2'], lock: DAILY_COPY, final: 'som_kenobi_historian_1', note: 'Smugglers get a version of the first quest where they slice the computer instead of hunting for the key. It takes place in the Old Republic Facility.' },
  { id: 'moral-choice', n: 'Moral choice', p: 'mustafar', q: ['som_kenobi_moral_choice_1'], note: 'Side with the executive or with the striking miners; each pays 20,000 credits and a different hologram.' },
  { id: 'reunite-shard', n: 'Reunite the shard', p: 'mustafar', q: ['som_kenobi_reunite_shard_1', 'som_kenobi_reunite_shard_2', 'som_kenobi_reunite_shard_3'], g: 'Crystal shard', rep: 'no' },
  { id: 'samaritan', n: 'Good samaritan', p: 'mustafar', q: ['som_kenobi_samaritan_1', 'som_kenobi_samaritan_2'], note: 'Keep Pwwoz’s crystal and his thugs come after you; try to return it and you fight Pwwoz himself.', final: 'som_kenobi_samaritan_1', rep: 'no' },
  { id: 'serpent-shard', n: 'The serpent shard', p: 'mustafar', q: ['som_kenobi_serpent_shard_1'] },
  { id: 'symbiosis', n: 'Symbiosis', p: 'mustafar', q: ['som_kenobi_symbiosis_1', 'som_kenobi_symbiosis_2'], g: 'Fluid container', rep: 'no', final: 'som_kenobi_symbiosis_1' },

  // ---------- Mustafar: the rest ----------
  { id: 'striking-miners', n: 'Striking miners', p: 'mustafar', q: ['som_striking_miners'] },
  { id: 'crazed-miners', n: 'Miner madness', p: 'mustafar', q: ['som_poison_miners'] },
  { id: 'maneater', n: 'Maneater', p: 'mustafar', q: ['som_maneater'] },
  { id: 'beetle-nests', n: 'Lava beetle nests', p: 'mustafar', q: ['som_lava_beetle_nest_destroy'] },
  { id: 'blackguard', n: 'The Blackguard problem', p: 'mustafar', q: ['som_blackguard_problem'] },
  { id: 'storm-lord', n: 'The Storm Lord', p: 'mustafar', q: ['som_storm_lord'] },
  { id: 'glyph-hunt', n: 'Glyph hunt', p: 'mustafar', q: ['som_glyph_hunt'] },
  { id: 'jenha-tar-cube', n: 'The cube of Jenha Tar', p: 'mustafar', q: ['som_jenha_tar_cube'], note: 'Gives the combining cube used on the Loot page.' },
  { id: 'xandank-trophy', n: 'Head of the packleader', p: 'mustafar', q: ['som_xandank_trophey'] },
  { id: 'jundak-skull', n: 'Jundak skull', p: 'mustafar', q: ['som_jundak_skull'], g: 'Jundak skull on display', at: 'Mensix facility', rep: 'no' },
  { id: 'blistmok-rug', n: 'Blistmok rug', p: 'mustafar', q: ['som_blistmok_rug'], g: 'Blistmok rug', at: 'Mensix facility', rep: 'no' },
  { id: 'jedi-dog', n: 'The Jedi’s watch dog', p: 'mustafar', q: ['som_jedi_dog'], g: 'Datapad', rep: 'no' },
  { id: 'explore-mustafar', n: 'Mustafar exploration', p: 'mustafar', q: ['som_mustafar_exploration'], g: 'Damaged map', at: 'Mensix facility', rep: 'no' },
  { id: 'markers', n: 'Survey markers of Mustafar', p: 'mustafar', q: ['som_exploration_berken', 'som_exploration_burning', 'som_exploration_crystal', 'som_exploration_mining', 'som_exploration_smoking', 'som_exploration_tulrus', 'som_exploration_volcano'], note: 'Seven areas, in any order; each pays on its own.' },
  { id: 'hunt-blistmok', n: 'Hunt: 25 blistmoks', p: 'mustafar', q: ['som_blistmok_hunt_25'], g: 'Blistmok heart (found or looted)', at: 'Mensix facility', rep: 'yes' },
  { id: 'hunt-xandank', n: 'Hunt: 25 xandanks', p: 'mustafar', q: ['som_xandank_hunt_25'], g: 'Xandank jaw (found or looted)', at: 'Mensix facility', rep: 'yes' },
  { id: 'hunt-tulrus', n: 'Hunt: 20 tulruses', p: 'mustafar', q: ['som_tulrus_hunt_20'], g: 'Tulrus horn (found or looted)', at: 'Mensix facility', rep: 'yes' },
  { id: 'hunt-jundak', n: 'Hunt: jundak teeth', p: 'mustafar', q: ['som_jundak_hunt_15'], g: 'Jundak hunter hologram', at: 'Mensix facility', rep: 'yes' },
  { id: 'hunt-beetle', n: 'Hunt: lava beetle beads', p: 'mustafar', q: ['som_lava_beetle_hunt_15'], g: 'Lava beetle beads', at: 'Mensix facility', rep: 'yes' },
  { id: 'hunt-flea', n: 'Hunt: lava fleas', p: 'mustafar', q: ['som_lava_flea_hunt'], g: 'Lava flea bounty', at: 'Mensix facility', rep: 'yes' },
  { id: 'hunt-tanray', n: 'Hunt: 20 tanrays', p: 'mustafar', q: ['som_tanray_hunt_20'], g: 'Lava lizard food', at: 'Mensix facility', rep: 'yes' },
];

/** Live quests that are only bookkeeping, or that nothing in the server gives out */
module.exports.skip = new Set([
  'ep3_clone_relics_jedi_starfighter_1_failed', 'ep3_hunt_sordaan_mouf_bet_lost', 'ep3_hunt_sordaan_uller_bet_lost', 'ep3_hunt_sordaan_walluga_bet_lost', 'ep3_hunt_sordaan_webweaver_bet_lost',
  'ep3_hunt_iluna_goto_arcona_compound', 'ep3_hunt_jerrol_seek_johnson', 'ep3_hunt_reward_2000_credits', 'ep3_hunt_sordaan_all_bets_reward', 'ep3_kachirho_takook_comm', 'ep3_myyydril_treesh_gather_2', 'ep3_trando_ysith_reward',
  'ep3_kash_station_contact_eyma_00', 'ep3_kash_station_contact_eyma_01',
  'som_hk_history_one', 'som_hk_history_two', 'som_hk_history_three', 'som_hk_history_four', 'som_hk_history_five', 'som_hk_history_six', 'som_hk_history_seven', 'som_hk_history_eight', 'som_hk_history_nine', 'som_hk_history_ten',
  'som_kenobi_main_quest_3_visible', 'som_kenobi_main_quest_3_b_visible', 'som_prelude_obiwan_check', 'som_sceismic_charges', 'som_story_arc_chapter_three_02', 'som_obi_wan_signal_1', 'som_obi_wan_signal_2',
]);
