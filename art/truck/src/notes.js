export const NOTES = {
  thumper: { kind: 'New weapon, replaces the bed gun', play: 'One robot aims, a second takes a shell from the rack, rams it in and slams the breech. It cannot hit anything close under the barrel. Each shot kicks the truck sideways and the driver has to catch it.', cost: 'Two people off their normal jobs, and a solo player needs a bot loader.', verdict: 'IN, for 3+ players or with a bot loader', why: 'The best co-op moment on the list: a shot needs gunner, loader and driver at once.' },
  harpoon: { kind: 'Extends Harpoon winch', play: 'The gunner aims the spear. It hooks an abomination, the reel drags it behind, and the driver swings it into wrecks. Cut the line if it starts pulling you off the road.', cost: 'A tethered giant drags your speed down and can yank the truck over.', verdict: 'IN', why: 'The current winch fires by itself. Hand-aiming and dragging turns it into a driving toy. The line physics is the expensive part.' },
  plow: { kind: 'Extends Plough', play: 'The driver lifts the blade to scoop bodies up and over, or holds it high as a shield while others work behind it.', cost: 'Weight on the nose, and a raised blade hides the road just ahead and cuts the radiator\u2019s air.', verdict: 'IN', why: 'Cheap to build: one hinge on an upgrade that already works.' },
  searchlight: { kind: 'Extends Spotlights', play: 'The passenger aims it by hand. It blinds runners for a moment and shows what is coming before the headlights can.', cost: 'The beam draws the horde.', verdict: 'IN, build first', why: 'Night is now most of the clock and this gives the passenger a job.' },
  shockcage: { kind: 'Extends Window cages', play: 'When the dead cling to the cab, anyone inside hits the button and the cage throws them off.', cost: 'Each burst drains the battery, so it competes with overclock.', verdict: 'IN', why: 'A clear answer to windscreen climbers with one button and a visible price.' },
  stacks: { kind: 'Extends Flame thrower', play: 'Side stacks belch fire above the roof.', cost: 'Heats the engine.', verdict: 'OUT as its own item', why: 'The flame goes up behind the cab, so it barely reaches climbers, and the shock cage clears them better. Keep this only as the top tier look of the flame thrower.' },
  armsocket: { kind: 'New, built on your core rule', play: 'A robot pulls off its own arm and plugs it into the breech. The gun then aims itself as well as that robot would and never needs a seat.', cost: 'You fight one-armed until you take it back, and a wrecked gun damages the arm.', verdict: 'IN, strongest on theme', why: 'Your body is your arsenal, on the truck.' },
  sling: { kind: 'New', play: 'A robot lies in the cradle, someone else pulls the latch, and it is thrown backwards onto whatever is chasing you (it replaces the bed gun); the driver aims by pointing the tail. It lands on a giant\u2019s weak point. It grapples back to the truck.', cost: 'Miss and that player is left on the road while the truck drives on.', verdict: 'Prototype first', why: 'Could be the clip people share, but it takes the whole bed (not with the Thumper) and can strand a player. Keep it only if a rough test is fun.' },
};
export const IDEAS = `
<h2>Further ideas, not modelled</h2>
<p><b>Lure speaker, IN later.</b> A loud box you drop to pull the horde away from a repair. Cheap, the noise system exists.</p>
<p><b>Wrecking ball on the crane, OUT.</b> Swinging physics over the network costs far more than it gives.</p>
<p><b>Rail gun or lasers, OUT.</b> Breaks the game's physical, no-neon tone.</p>
<p><b>Oil slick, OUT.</b> Mines and smoke already cover it.</p>
<h2>Your agent's list: IN</h2>
<p>Breakdown warnings before a stall (do this first). Windscreen climbers. Headlights that break, with flares. Bonnet-up repairs. Roadblock ambushes. One-tap callouts. End-of-run black box card. One limb jury-rig: an armour plate over broken glass.</p>
<h2>Already planned or built</h2>
<p>Far landmarks, the cab radio and noise drawing the dead are already in the plan or code. Check them before asking for them again.</p>
<h2>Your agent's list: OUT</h2>
<p>Slipstream (only 5 or 6 player squads have two trucks). Magnet-looting at 120 km/h (fiddly netcode, hard to see). Seat percentage perks (nobody notices them). Engine-off stealth (fights the loud action tone). The carry arrow, unless carrying feels bad in playtest.</p>`;
