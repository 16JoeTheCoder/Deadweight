> **History (26 Dec 2026):** the Slice 7 and 8 prompts were rewritten after Josef's playtest. Ideas here are backlog only; build one only if Josef picks it.

# Ideas for slices 7 and 8

What was picked is in `SLICE-7-PROMPT.md` and `SLICE-8-PROMPT.md`. This is the list behind it, with the reasons.

Every idea was judged against what Deadweight is: a squad of machines on the run, bodies that come apart, short clear screens, light on weak computers. **Do** means worth building. **Try** means build the smallest version and judge it by playing. **No** is listed so nobody proposes it again.

## Before anything new
1. **Play it. (Do)** Nobody has played a whole run by hand yet. Three evenings with friends will change this list more than any idea on it. Write down heat, fuel and scrap at every truck, and where each run ended.
2. **Balance from that. (Do)** Machines alone, loud, win about a quarter of legs. The first act should forgive one mistake, the second none.
3. **First two minutes. (Do)** The first town should teach shoot, grapple, lost arm, spare arm, by what stands in the way and not by text.

## Slice 7: the road worth travelling
4. **Hide the truck. (Do)** Pick where to park: near means a short walk and more patrols, far the other way round. Lying low becomes a choice made before the shooting.
5. **Search parties that remember. (Do)** At high heat a hunter squad follows across legs. It keeps its wounds and its leader. Cheap: a saved seed and a body mask.
6. **Traders and wrecks by the road. (Try)** One screen between legs: swap a spare leg for fuel. Only if it stays a single glance.
7. **Storm, blackout, dawn during a leg. (Try)** Light and weather that change halfway alter who sees whom. The sky already takes its values from a table; the cost is teaching sight ranges to follow.
8. **Objectives with two hands. (Do)** Carry the cell together, one holds the gate while another crosses. Machines must be able to do either half, or single player suffers.
9. **Base building. (No)** It stops the road, and the road is the game.
10. **A hundred guns. (No)** The bench already makes more than anybody tries. Better: three parts that change how you play.

## Slice 7: enemies and squad
Today: every fighter senses, scores a handful of actions and picks one; squads run plays from a list; paths come from a precomputed net over the map. Aim is deliberately human. No learned network is installed: two rounds of training did not beat the hand-written tactics on unseen maps.

11. **One path budget for the whole fight. (Do)** Searches should queue and share a fixed time per tick, nearest to a player first. Keeps the worst tick flat, which matters most on the server.
12. **One search for many. (Do)** Six fighters heading for the same place can share one distance field. Fewer searches and better flanks, since each can pick a different way down the same slope.
13. **Think less often when far. (Do)** Beyond 60 m and unseen, decide four times less often. Must never show: test it by comparing fights with and without.
14. **Fear and nerve. (Do)** Losing the leader, an arm or two friends should make some run, some hide and some surrender the ground. It makes fights readable and gives sneaking a payoff.
15. **Reading your habits. (Try)** Count per run where the player attacks from (roof, grapple, long range) and let later squads favour an answer. A table of six numbers, not a network.
16. **Machines that learn between runs. (Try)** The training tool exists. A guess worth testing: rewarding only the win teaches hiding. Reward pressure, spread and time to contact, score on maps it never saw, and only let it nudge the choice of plays. Install it only if it wins blind against the hand-written one.
17. **Squad that acts on its surroundings. (Do)** Use the power cell, the camera, a parked truck as cover, a door as a choke. Label such places when the map is made, so it costs nothing in the fight.
18. **Better aim for enemies. (No)** Harder should mean cleverer, never faster hands.

## Slice 7: server and speed
19. **Watch a real fight on the Lighthouse machine first. (Do)** `/health` shows it. Everything below waits for that number.
20. **Send far bodies less often. (Do)** Half the rate beyond 60 m. Perhaps a third less traffic.
21. **UDP-like line by WebTransport, WebSocket as fallback. (Try)** Fixes hitches on bad lines. Needs a certificate and a second code path; only if friends notice hitches.
22. **Keep running fights through a restart. (No)** The run is saved at every truck. Enough.

## Slice 8: reasons to come back
23. **Road of the day. (Do)** Same seed for everybody, one try, result as a postcard to send. No accounts, no list on the server.
24. **Your crew has a past. (Do)** Paint, dents and nicknames survive a run; the lost ones hang as plates in the truck. Little work, a lot of heart.
25. **Friend against friend: hunters. (Try)** Two people join the other side late in a leg. Rests on the same rooms. Balance is a slice of its own.
26. **Look back. (Try)** The last ten seconds from the enemy's eyes when a body is lost. The packets are already there; the camera is the work.
27. **Controller. (Do)** The order wheel suits it. Needs aim help that is honest online.
28. **Phone. (No)** Aim, grapple and orders at once do not fit on glass.
29. **Accounts, ranks, shop. (No)** Against the whole idea of name, code, play.
30. **A list of open rooms. (Try)** While few people play, a stranger's room one click away helps. Needs a switch per room, since a code is a promise of privacy.
