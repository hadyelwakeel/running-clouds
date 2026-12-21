CHARACTER FRAME SET - 26 frames
===============================

From the reference photo Hady sent (boy with green/yellow chevron cap,
cream galabeya, red-orange vest, orange slip-on shoes).

views/   16 frames, 8 camera angles at eye level + the same 8 from 35 degrees above
         view_front, view_frontleft, view_left, view_backleft, view_back,
         view_backright, view_right, view_frontright  (+ view_high_* versions)
jump/    6 frames: 01 crouch, 02 take-off, 03 rise, 04 apex, 05 descend, 06 land
fall/    4 frames: 01 stumble, 02 airborne, 03 on the ground with birds circling
         his head, 04 sitting up dazed with the birds still there

FILE FORMAT
- PNG with transparent background, 1024 x 1024 px
- standing character is 900 px tall in every frame, same scale throughout
- ground line is y = 990 px for frames standing on the ground
- airborne frames (jump 02-05, fall 02) are lifted above the ground line; the
  exact offset is in manifest.json as air_lift_px

manifest.json lists every file with a one-line description.

These are AI renders built from the one reference photo, so small details drift
between frames (a few hair strands, the exact fold of the galabeya). The face,
cap, vest, colours and proportions stay consistent.

------------------------------
مجموعة فريمات الشخصية - ٢٦ فريم
١٦ فريم من ٨ زوايا (مستوى العين + من فوق بـ٣٥ درجة)، ٦ فريمات نط،
و٤ فريمات وقوع، آخر اتنين منهم والعصافير حوالين راسه.
كلها PNG بخلفية شفافة ١٠٢٤×١٠٢٤، وطول الشخصية ٩٠٠ بكسل في كل فريم،
وخط الأرض عند y = 990.
