#!/bin/sh
# Joins the three parts into the one file you paste into Apps Script.
cd "$(dirname "$0")" && { echo '// Zgrajeno z build.sh iz core.js, vapid.js in Code.js. Ne urejaj tukaj.'; grep -hv '^if (typeof module' ../core.js vapid.js Code.js; } > Prihod.gs
