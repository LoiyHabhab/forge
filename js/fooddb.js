// Built-in offline food database. Values are per 100 g (or 100 ml for drinks, flag "ml"), from USDA FoodData Central-style
// reference values. Mixed dishes flagged "est" are typical-recipe estimates (restaurant/home versions vary a lot).
// Row format: id|Name|kcal|protein|carbs|fat|category|servings (label=grams;...)|search aliases|flags
export const CATS = { br: 'Breakfast & bread', gr: 'Rice, pasta & potatoes', da: 'Dairy & eggs', me: 'Meat & poultry', fi: 'Fish & seafood', le: 'Beans, lentils & tofu', ve: 'Vegetables', fr: 'Fruit', nu: 'Nuts & seeds', fa: 'Oils, sauces & spreads', sn: 'Snacks & sweets', dr: 'Drinks', ar: 'Middle Eastern', wo: 'World & restaurant', ff: 'Fast food' };
const RAW = `
egg|Egg, whole (boiled or raw)|143|12.6|0.7|9.5|da|1 large egg=50;1 medium egg=44|eggs hard boiled soft boiled poached beid bayd|
eggw|Egg white|52|10.9|0.7|0.2|da|1 large egg white=33;1 cup=243|whites albumen|
eggf|Fried egg|196|13.6|0.8|15|da|1 large fried egg=46|fried eggs sunny side|
eggs|Scrambled eggs (with milk & butter)|149|10|1.6|11|da|2 eggs scrambled=120;1 cup=220|scrambled|
omel|Omelette, plain|154|10.6|0.6|12|da|2-egg omelette=120;3-egg omelette=180|omelet ejja|
milkw|Milk, whole (3.25%)|61|3.2|4.8|3.3|da|1 cup (240 ml)=244;1 glass (250 ml)=250;splash in coffee=30|milk full fat haleeb|ml
milk2|Milk, semi-skimmed (2%)|50|3.3|4.8|2|da|1 cup (240 ml)=244;1 glass (250 ml)=250;splash in coffee=30|milk low fat reduced fat 2 percent|ml
milks|Milk, skim|34|3.4|5|0.1|da|1 cup (240 ml)=245;1 glass (250 ml)=250|milk skimmed fat free nonfat|ml
oatm|Oat milk|46|1|6.6|1.5|da|1 cup (240 ml)=240;splash in coffee=30|oat drink plant milk|ml
soym|Soy milk, unsweetened|33|2.9|1.7|1.6|da|1 cup (240 ml)=240|soya milk plant milk|ml
almm|Almond milk, unsweetened|15|0.6|0.3|1.2|da|1 cup (240 ml)=240|almond drink plant milk|ml
gyn|Greek yogurt, plain nonfat|59|10.2|3.6|0.4|da|1 pot (170 g)=170;1 cup=245;3 tbsp=45|greek yoghurt 0% fat free skyr style laban|
gyf|Greek yogurt, plain full-fat (5%)|97|9|3.9|5|da|1 pot (170 g)=170;1 cup=245;3 tbsp=45|greek yoghurt whole|
yog|Yogurt, plain whole milk|61|3.5|4.7|3.3|da|1 pot (150 g)=150;1 cup=245|yoghurt laban zabadi natural|
yogf|Fruit yogurt, low-fat|99|4|18.6|1.2|da|1 pot (150 g)=150|flavoured yoghurt strawberry|
skyr|Skyr, plain|63|11|4|0.2|da|1 pot (150 g)=150|icelandic yogurt|
kefir|Kefir, low-fat|41|3.8|4.5|0.9|da|1 cup (240 ml)=243|kefir drink|ml
ayran|Ayran / laban drink|35|1.7|2.6|1.9|dr|1 glass (250 ml)=250;1 cup=240|yogurt drink doogh laban ayran|ml
labneh|Labneh|165|7|4|13.5|ar|1 tbsp=15;2 tbsp=30;1 small bowl=100|labne labaneh strained yogurt|
cott|Cottage cheese (2%)|81|10.5|4.8|2.3|da|1/2 cup=113;1 cup=226;1 tub (250 g)=250|cottage|
ched|Cheddar cheese|403|24.9|1.3|33.1|da|1 slice=28;1 oz=28;1 tbsp grated=7|cheese cheddar|
mozz|Mozzarella, part-skim|254|24.3|2.8|15.9|da|1 oz=28;1 stick=28;1/4 cup grated=28|mozarella pizza cheese|
mozf|Mozzarella, fresh (whole milk)|300|22.2|2.2|22.4|da|1 ball (125 g)=125;1 slice=30|buffalo mozzarella fior di latte|
feta|Feta / white cheese|264|14.2|4.1|21.3|da|1 oz=28;1 cube=17;1 slice=30|white cheese jibneh beyaz peynir bulgarian|
akkawi|Akkawi / Nabulsi cheese|280|20|1.5|22|ar|1 slice=30|akawi nabulsi white cheese|est
hallo|Halloumi|321|21|1.6|26|da|1 slice=30;1/2 block=110|haloumi hellim grilled cheese|
parm|Parmesan|392|35.8|3.2|25.8|da|1 tbsp grated=5;1 oz=28|parmigiano grana|
gouda|Gouda / Edam|356|24.9|2.2|27.4|da|1 slice=28|edam dutch cheese|
brie|Brie / Camembert|334|20.8|0.5|27.7|da|1 oz=28|camembert soft cheese|
goatc|Goat cheese, soft|364|21.6|0.1|29.8|da|1 oz=28|chevre|
ricot|Ricotta, whole milk|174|11.3|3|13|da|1/4 cup=62;1/2 cup=124|ricotta|
paneer|Paneer|300|18|3.5|24|da|1 cube=20;1 portion=100|indian cheese|
crch|Cream cheese|350|6.2|5.5|34.4|da|1 tbsp=15;2 tbsp=30|philadelphia soft cheese|
butter|Butter|717|0.9|0.1|81|fa|1 tsp=5;1 tbsp=14;1 pat=5|butter zebda|
ghee|Ghee|876|0.3|0|99.5|fa|1 tsp=5;1 tbsp=13|clarified butter samneh samna|
cream|Heavy cream|340|2.8|2.7|36|da|1 tbsp=15;1/4 cup=60|double cream whipping cream|ml
sourc|Sour cream|198|2.4|4.6|19.4|da|1 tbsp=12;2 tbsp=24|soured cream|
whey|Whey protein powder|400|78|8|6|da|1 scoop (30 g)=30;1 heaped scoop=35|protein powder shake isolate casein|
icecr|Ice cream, vanilla|207|3.5|23.6|11|sn|1 scoop=66;1/2 cup=66|ice cream gelato booza|
choccm|Chocolate milk|76|3|12|1.9|dr|1 glass (250 ml)=250;1 cup=250|chocolate milk|ml
mshake|Milkshake, vanilla (fast food)|112|3.9|17.8|3|dr|small=350;medium=450;large=600|milkshake shake|ml
wbread|White bread|266|8.5|49|3.3|br|1 slice=28;1 thick slice=40|toast white sandwich bread|
wwbread|Whole wheat bread|252|12.4|42.7|3.5|br|1 slice=32|wholemeal brown bread toast|
mgbread|Multigrain / seeded bread|265|13.4|43.3|4.2|br|1 slice=30|granary seeded bread|
rye|Rye bread|259|8.5|48.3|3.3|br|1 slice=32|pumpernickel rye|
sourd|Sourdough / French bread / baguette|274|10.8|52|2.4|br|1 slice=50;10 cm baguette=60|baguette french stick sourdough|
pita|Pita bread, white|275|9.1|55.7|1.2|br|1 large pita=60;1 small pita=28;1/2 large pita=30|pitta khubz arabic bread shrak|
pitaw|Pita bread, whole wheat|266|9.8|55|2.6|br|1 large pita=64;1 small pita=28|wholemeal pitta brown arabic bread|
saj|Flatbread (saj / markook / lavash)|275|9|56|1.5|ar|1 sheet=60;1/2 sheet=30|markouk lavash shrak saj bread wrap|
naan|Naan bread|291|9.6|50.4|5.7|br|1 naan=90;1/2 naan=45|nan|
roti|Roti / chapati|300|9|47|8.5|br|1 roti=40|chapatti paratha flatbread|est
tortf|Tortilla, flour|304|8.2|49.4|8|br|1 medium (8 inch)=45;1 large wrap (10-12 inch)=70|wrap tortilla|
tortc|Tortilla, corn|218|5.7|44.6|2.9|br|1 tortilla=26|corn tortilla taco shell|
bagel|Bagel, plain|257|10|50.5|1.6|br|1 bagel=105;1 mini bagel=30|bagel|
emuf|English muffin|227|8.9|44.2|1.7|br|1 muffin=57|english muffin|
bun|Burger bun|279|9.5|49.5|4.3|br|1 bun=50|hamburger roll brioche bun hot dog bun|
croiss|Croissant|406|8.2|45.8|21|br|1 croissant=57;1 large croissant=80|croissant|
painc|Pain au chocolat|414|7.2|45|22.5|br|1 piece=60|chocolate croissant|est
kaak|Ka'ak (sesame bread ring)|300|9|55|5|ar|1 ring=100|kaak simit jerusalem bread|est
manz|Manakish za'atar|320|7.5|40|15|ar|1 piece=130|manaeesh manakeesh zaatar zatar pie|est
manc|Manakish with cheese|300|12|32|14|ar|1 piece=150|manaeesh jibneh cheese pie|est
oats|Rolled oats (dry)|379|13.2|67.7|6.5|br|1/2 cup=40;1 cup=80;1 tbsp=5|oatmeal porridge oats dry|
oatc|Oatmeal, cooked with water|71|2.5|12|1.5|br|1 cup=234;1 bowl=250|porridge oatmeal cooked|
porr|Porridge made with milk|100|4|14|3|br|1 bowl=250|porridge oats milk|est
cornf|Cornflakes|357|7.5|84|0.4|br|1 serving (30 g)=30;1 cup=28|corn flakes cereal|
sugc|Sugary breakfast cereal|375|4.5|88|1|br|1 serving (30 g)=30;1 cup=40|frosted flakes coco pops cereal|
bran|Bran flakes|340|10|70|2.3|br|1 serving (30 g)=30|bran cereal all bran|
wbix|Wheat biscuits (e.g. Weetabix)|362|12|69|2|br|1 biscuit=19;2 biscuits=38|weetabix shredded wheat|
gran|Granola|450|10|64|17|br|1/2 cup=55;1/4 cup=28;1 tbsp=8|granola crunchy cereal|
muesli|Muesli|363|10|66|6|br|1 serving=45;1/2 cup=45|muesli bircher|
panc|Pancakes|227|6.4|28.3|9.7|br|1 medium (10 cm)=40;1 large (15 cm)=77|pancake hotcakes|
waffle|Waffle|291|7.9|33|14.1|br|1 waffle=75|waffles|
rcake|Rice cakes|387|8.2|81.5|2.8|sn|1 cake=9|rice cake puffed|
crack|Crackers, plain|418|9.5|74|8.6|sn|5 crackers=15;1 cracker=3|saltines crackers|
crisp|Wholegrain crispbread|350|9|66|1.7|sn|1 slice=10|ryvita crispbread|
ricew|White rice, cooked|130|2.7|28.2|0.3|gr|1 cup=158;1/2 cup=79;1 restaurant portion=250;1 tbsp=12|rice ruz rooz plain rice|
riceb|Brown rice, cooked|123|2.7|25.6|1|gr|1 cup=195;1/2 cup=98|brown rice|
basm|Basmati rice, cooked|121|3.5|25.2|0.4|gr|1 cup=160;1 restaurant portion=250|basmati rice|
ricev|Rice with vermicelli (Arabic rice)|160|3|30|3|ar|1 cup=170;1 plate portion=250|ruz bi shareeyeh vermicelli rice lebanese rice|est
pasta|Pasta, cooked|158|5.8|30.9|0.9|gr|1 cup=140;1 plate=250|spaghetti penne macaroni noodles pasta|
pastad|Pasta, dry|371|13|74.7|1.5|gr|1 portion (75 g dry)=75;100 g=100|spaghetti dry uncooked|
pastaw|Whole wheat pasta, cooked|149|6|29.9|1.7|gr|1 cup=140;1 plate=250|wholemeal pasta|
noodle|Egg noodles, cooked|138|4.5|25|2.1|gr|1 cup=160|noodles|
ricen|Rice noodles, cooked|108|1.8|24|0.2|gr|1 cup=176|vermicelli rice noodles|
inst|Instant noodles (dry block)|440|9|63|17|gr|1 pack=85|ramen instant noodles indomie maggi|
cous|Couscous, cooked|112|3.8|23.2|0.2|gr|1 cup=157;1/2 cup=80|couscous|
bulg|Bulgur, cooked|83|3.1|18.6|0.2|gr|1 cup=182;1/2 cup=91|burghul bulghur|
quin|Quinoa, cooked|120|4.4|21.3|1.9|gr|1 cup=185;1/2 cup=92|quinoa|
potb|Potato, boiled|87|1.9|20.1|0.1|gr|1 medium=170;1 small=100;1 cup diced=156|potatoes boiled batata|
potk|Baked potato (with skin)|93|2.5|21.2|0.1|gr|1 medium=173;1 large=300|jacket potato baked|
spot|Sweet potato, baked|90|2|20.7|0.2|gr|1 medium=114;1 large=180|sweet potato yam|
mash|Mashed potatoes (milk & butter)|113|1.9|16.8|4.2|gr|1 cup=210;1 scoop=100|mash mashed potato|
roastp|Roast potatoes|150|2.5|22|6|gr|1 piece=60;1 portion=200|roasted potatoes|est
fries|French fries|312|3.4|41.4|14.7|ff|small=75;medium=115;large=150|chips fries french fries batata|
hashb|Hash brown|270|2.5|28|17|ff|1 patty=55|hashbrown|est
corn|Sweet corn, cooked|96|3.4|21|1.5|ve|1 ear=100;1 cup=164|corn on the cob maize|
chkb|Chicken breast, grilled/roasted (skinless)|165|31|0|3.6|me|1 palm-size piece=100;1 small breast=120;1 large breast=200|chicken breast grilled dajaj|
chkbr|Chicken breast, raw|120|22.5|0|2.6|me|1 small breast=150;1 large breast=250|raw chicken|
chkt|Chicken thigh, cooked (skinless)|209|26|0|10.9|me|1 thigh (meat)=70|chicken thigh boneless|
chkd|Chicken drumstick, roasted (with skin)|216|27|0|11.2|me|1 drumstick (meat)=70|chicken leg drumstick|
chkw|Chicken wings, roasted (with skin)|290|27|0|19.5|me|1 wing (meat)=32;6 wings=190|wings buffalo|
chkr|Rotisserie chicken (meat & skin)|239|27.3|0|13.6|me|1/4 chicken (meat)=150;1 portion=100|roast chicken whole chicken farrouj|
chkf|Fried chicken (breaded, with skin)|260|24.8|9|13.2|ff|1 piece (breast)=160;1 piece (drumstick)=75|fried chicken kfc broasted|
nugg|Chicken nuggets|290|15|17|18|ff|1 nugget=16;6 nuggets=96;9 nuggets=144|nuggets mcnuggets|
tend|Chicken tenders / strips (breaded)|270|18|15|15|ff|1 strip=45;3 strips=135|chicken strips tenders goujons zinger|est
turk|Turkey breast, sliced (deli)|104|17.1|4.2|1.7|me|1 slice=20;3 slices=60|turkey slices deli meat|
turkm|Ground turkey, cooked|189|27|0|8.3|me|1 portion=100|turkey mince|
gbf|Ground beef 85/15, cooked|250|25.9|0|15.4|me|1 portion=100;1/4 lb raw (cooked)=85|minced beef mince hamburger meat|
gbl|Ground beef 95% lean, cooked|164|25.4|0|6.4|me|1 portion=100|lean mince extra lean|
steak|Beef steak (sirloin), grilled|206|29|0|9.3|me|1 palm-size piece=100;1 steak=180|steak sirloin beef|
ribeye|Ribeye steak, grilled|291|24|0|21|me|1 steak=200;1 portion=100|rib eye steak entrecote|
lambl|Lamb, roasted (leg)|258|25.6|0|16.5|me|1 portion=100;2 slices=85|lamb roast leg|
lambc|Lamb chop, grilled|297|25|0|21|me|1 chop (meat)=60|lamb chops cutlets|
porkc|Pork loin chop, cooked|231|26|0|13.9|me|1 chop=150;1 portion=100|pork chop|
bacon|Bacon, pan-fried|541|37|1.4|42|me|1 rasher/slice=8;3 slices=24|bacon|
saus|Pork sausage, cooked|320|18|1.4|27|me|1 small link=25;1 large sausage=50|sausage banger|est
sujuk|Sujuk (spiced beef sausage)|310|18|2|25.5|ar|5 slices=30;1 portion=60|sucuk soujouk beef sausage|est
salami|Salami / pepperoni|380|22|1.5|32|me|1 slice=10;5 slices=50|salami pepperoni|
ham|Ham, sliced|120|17|2|4.5|me|1 slice=20;3 slices=60|ham|
jerky|Beef jerky|410|33|11|25.6|sn|1 small bag=28|jerky biltong|
kofta|Kofta / kafta kebab (grilled)|250|17|4|18|ar|1 skewer=75;2 skewers=150|kefta kafta kufta kebab minced meat|est
shish|Lamb shish kebab (grilled)|220|26|1|12.5|ar|1 skewer=80|shish kebab lamb cubes tikka|est
tawook|Shish tawook (chicken skewer)|175|27|2|6.5|ar|1 skewer=100;1 plate portion (meat)=200|shish taouk chicken kebab skewer|est
shwcm|Chicken shawarma meat|210|24|3|11|ar|1 portion=150;1 plate portion=200|shawarma shawerma chicken|est
shwbm|Beef/lamb shawarma meat|240|22|3|16|ar|1 portion=150|shawarma lahme meat doner|est
shwcw|Chicken shawarma wrap (with garlic sauce)|230|13|22|10|ar|1 wrap=250;1 small wrap=180|shawarma sandwich chicken wrap toum|est
shwbw|Beef shawarma wrap|245|12|22|12|ar|1 wrap=250;1 small wrap=180|shawarma sandwich beef lamb|est
shwpl|Shawarma plate (meat, rice/fries, salad, sauce)|190|11|17|9|ar|1 plate=450|shawarma platter arabi|est
doner|Döner / gyro wrap|220|10|22|10|ar|1 wrap=280|doner kebab gyro gyros|est
falaf|Falafel|333|13.3|31.8|17.8|ar|1 small ball=17;1 large ball=30;5 small balls=85|falafel tamiya taameya|
falw|Falafel wrap (with tahini & salad)|230|7|28|10|ar|1 wrap=250|falafel sandwich|est
hummus|Hummus|166|7.9|14.3|9.6|ar|1 tbsp=15;2 tbsp=30;1/4 cup=60;1 restaurant plate=200|houmous hommos humus chickpea dip|
baba|Baba ghanoush / moutabal|130|3|8|10|ar|2 tbsp=30;1 restaurant plate=200|baba ganoush mutabbal moutabal eggplant dip|est
muham|Muhammara|300|5|16|24|ar|2 tbsp=30|muhammara red pepper walnut dip|est
tahini|Tahini|595|17|21.2|53.8|ar|1 tsp=5;1 tbsp=15|tahina sesame paste|
tarat|Tahini sauce (thinned)|300|9|10|27|ar|1 tbsp=15;2 tbsp=30|tarator tahini sauce|est
toum|Garlic sauce (toum)|650|1|6|70|ar|1 tsp=5;1 tbsp=14|toum garlic sauce|est
tabb|Tabbouleh|120|2.5|12|7.5|ar|1 cup=160;1 side bowl=200|tabouleh tabouli parsley salad|est
fatt|Fattoush|120|2|11|8|ar|1 bowl=200;1 side=120|fattoush salad|est
grsal|Greek salad (with feta & oil)|110|3.5|5|9|wo|1 bowl=250;1 side=150|horiatiki salad|est
kibbeh|Kibbeh, fried|250|12|22|13|ar|1 piece=55|kibbe kubba|est
dolma|Stuffed grape leaves (rice)|170|3|20|9|ar|1 piece=25;5 pieces=125|warak enab dolma dolmades yalanji|est
mahshi|Stuffed vegetables (rice & meat)|110|5|12|4.5|ar|1 piece=100;1 plate=350|mahshi kousa mehshi dolma stuffed zucchini|est
mujad|Mujaddara (lentils & rice)|160|6|24|4.5|ar|1 cup=200;1 plate=300|mujadara mejadra|est
foul|Foul medames|130|7|15|4.5|ar|1 bowl=250;1/2 cup=125|ful medames fava beans foul|est
kosh|Koshari|160|5.5|28|3.5|ar|1 plate=400;1 small=250|koshary kushari|est
kabsa|Kabsa / mandi (chicken & rice)|175|10|20|6|ar|1 plate=400;1 cup=200|kabsa mandi majboos machboos chicken rice biryani|est
maql|Maqluba|160|7|20|6|ar|1 plate=350|maqlouba makloubeh upside down|est
mansaf|Mansaf|190|11|17|9|ar|1 plate=450|mansaf jameed lamb rice|est
musak|Musakhan|250|14|18|14|ar|1 roll=150;1 piece=250|musakhan chicken sumac|est
fatteh|Fatteh (chickpeas, yogurt, bread)|170|6|15|9.5|ar|1 bowl=300|fatteh fattet hummus|est
arayes|Arayes (meat-stuffed pita)|280|13|22|15.5|ar|1 piece=100|arayes|est
sfeeha|Sfeeha (meat pie)|270|11|28|12.5|ar|1 piece=60|sfiha lahm bi ajeen meat pie|est
fatay|Fatayer (spinach pie)|230|5|30|10|ar|1 piece=80|fatayer spinach pie sabanekh|est
samb|Sambousek (meat, fried)|300|10|28|17|ar|1 piece=40|sambusak samosa|est
lahm|Lahmacun|230|10|30|8|ar|1 piece=130|lahmajoun lahmacun turkish pizza|est
burek|Börek / burek (cheese)|290|9|27|16|ar|1 piece=120|borek burek cheese pie|est
lentsp|Lentil soup|90|4.5|13|2.2|ar|1 bowl=300;1 cup=245|shorbat adas lentil soup mercimek|est
molok|Molokhia with chicken|70|6|4|3|ar|1 bowl=300|mulukhiyah molokhia|est
bamia|Bamia (okra stew with meat)|100|6|7|5.5|ar|1 bowl=300|bamya okra stew|est
batata|Batata harra (spicy potatoes)|160|2|18|9|ar|1 plate=200|batata harra spicy potatoes|est
shaksh|Shakshuka|110|6|6|7|ar|1 portion (2 eggs)=300|shakshouka menemen eggs tomato|est
moussa|Moussaka|135|7|8|8.5|wo|1 portion=300|moussaka musakhan|est
souvl|Souvlaki (pork skewer)|200|25|2|10.5|wo|1 skewer=100|souvlaki|est
tzatz|Tzatziki|95|4|4|7|wo|2 tbsp=30;1 small bowl=100|tzatziki cacik|est
baklava|Baklava|428|6.7|37.6|29|ar|1 piece=30|baklawa|
knafeh|Knafeh|320|7|40|15|ar|1 piece=150;1 small piece=100|kunafa kanafeh kunefe|est
basbo|Basbousa / namoura|350|4|55|13|ar|1 piece=60|basbousa namoura harissa revani|est
maam|Ma'amoul (date)|420|5|60|18|ar|1 piece=35|maamoul date cookie|est
halva|Halva (tahini)|540|12|55|30|ar|1 piece=30|halawa halva helva|
rpud|Rice pudding (muhallabia)|130|3.5|22|3|ar|1 bowl=200;1 cup=150|muhallabia roz bel laban sutlac rice pudding|est
dates|Dates|277|1.8|75|0.2|fr|1 medjool date=24;1 small date (deglet)=7;3 medjool dates=72|tamr tamar dates medjool|
olives|Olives|145|1|3.8|15.3|ar|5 olives=20;10 olives=40|zaitoun zeytin olives|
pickle|Pickles (cucumber)|11|0.3|2.3|0.2|ve|1 spear=35;1 small pickle=35|pickles kabees turshi gherkin|
tcoffee|Turkish / Arabic coffee (with sugar)|33|0.1|8|0|dr|1 small cup=60|ahweh qahwa turkish coffee|ml
minttea|Mint tea (with sugar)|20|0|5|0|dr|1 glass=200|atay shai tea sweet|ml
salmon|Salmon, cooked|206|22.1|0|12.4|fi|1 fillet=150;1 portion=100|salmon fish|
tunaw|Tuna, canned in water (drained)|116|25.5|0|0.8|fi|1 small can (drained)=112;1/2 can=56|tuna can tin|
tunao|Tuna, canned in oil (drained)|198|29|0|8.2|fi|1 small can (drained)=112|tuna oil|
cod|White fish (cod/haddock), baked|105|22.8|0|0.9|fi|1 fillet=150|cod haddock hake fish|
tilap|Tilapia / sea bream, baked|128|26|0|2.7|fi|1 fillet=120|tilapia bream bass hamour fish|
shrimp|Shrimp / prawns, cooked|99|24|0.2|0.3|fi|1 portion=100;5 large shrimp=40|prawns shrimp jumbo|
sard|Sardines, canned in oil (drained)|208|24.6|0|11.5|fi|1 can (drained)=90|sardines|
fishf|Fried fish (battered)|230|14|16|12|fi|1 fillet=150|fish and chips fried fish|est
fishst|Fish fingers / sticks|214|12.5|19|9.7|fi|1 finger=28;4 fingers=112|fish sticks fingers|
sushis|Sushi, salmon nigiri|160|7|26|3|wo|1 piece=30;6 pieces=180|sushi nigiri|est
sushic|Sushi roll (e.g. California)|140|3.5|24|3.5|wo|1 piece=30;1 roll (8 pieces)=240|maki sushi roll california|est
chick|Chickpeas, cooked/canned|164|8.9|27.4|2.6|le|1 cup=164;1/2 cup=82;1 can (drained)=240|chickpeas garbanzo hummus beans|
lent|Lentils, cooked|116|9|20.1|0.4|le|1 cup=198;1/2 cup=99|lentils adas dal|
blackb|Black beans, cooked|132|8.9|23.7|0.5|le|1 cup=172;1/2 cup=86|black beans|
kidb|Kidney beans, cooked|127|8.7|22.8|0.5|le|1 cup=177;1/2 cup=89|red kidney beans|
fava|Fava / broad beans, cooked|110|7.6|19.7|0.4|le|1 cup=170|fava beans broad beans foul|
bakedb|Baked beans, canned|94|4.8|21|0.4|le|1/2 can=200;1 cup=254|baked beans heinz|
edam|Edamame|121|11.9|8.9|5.2|le|1 cup (shelled)=155|soybeans edamame|
tofu|Tofu, firm|144|17.3|2.8|8.7|le|1 block (400 g)=400;1 portion=100|tofu bean curd|
tempeh|Tempeh|192|20.3|7.6|10.8|le|1 portion=100|tempeh|
pbut|Peanut butter|588|25|20|50|fa|1 tbsp=16;1 tsp=5|peanut butter pb|
almond|Almonds|579|21.2|21.6|49.9|nu|1 handful (23 nuts)=28;10 almonds=12|almonds lawz|
walnut|Walnuts|654|15.2|13.7|65.2|nu|1 handful=28;1 walnut half=2|walnuts jouz|
cashew|Cashews|553|18.2|30.2|43.9|nu|1 handful=28|cashew nuts|
pista|Pistachios|560|20.2|27.2|45.3|nu|1 handful (49 nuts)=28|pistachio fustuq|
peanut|Peanuts, dry roasted|585|24.4|21.3|49.7|nu|1 handful=28|peanuts fool sudani|
mixnut|Mixed nuts, roasted|607|20|21|54|nu|1 handful=28|nuts mixed|
trail|Trail mix|462|13.8|44.9|29.4|sn|1 handful=30|trail mix nuts raisins|
sunfl|Sunflower seeds|584|20.8|20|51.5|nu|1 tbsp=9;1 handful=28|sunflower seeds bizr|
pumpk|Pumpkin seeds|559|30.2|10.7|49.1|nu|1 tbsp=9;1 handful=28|pepitas pumpkin seeds|
chia|Chia seeds|486|16.5|42.1|30.7|nu|1 tbsp=12|chia|
flax|Flaxseed, ground|534|18.3|28.9|42.2|nu|1 tbsp=7|linseed flax|
sesame|Sesame seeds|573|17.7|23.4|49.7|nu|1 tbsp=9;1 tsp=3|sesame simsim|
brocc|Broccoli, cooked|35|2.4|7.2|0.4|ve|1 cup=156;1 portion=80|broccoli|
spin|Spinach, raw|23|2.9|3.6|0.4|ve|1 cup=30;1 handful=30|spinach sabanekh|
lett|Lettuce / salad leaves|15|1.4|2.9|0.2|ve|1 cup=40;1 bowl=80|lettuce rocket arugula salad greens mixed leaves|
kale|Kale, raw|35|2.9|4.4|1.5|ve|1 cup=21|kale|
tomato|Tomato|18|0.9|3.9|0.2|ve|1 medium=123;1 cherry tomato=17;1 cup chopped=180|tomatoes banadoura|
cucum|Cucumber|15|0.7|3.6|0.1|ve|1 medium=200;1 cup sliced=104;1 small (Persian)=100|cucumber khiyar|
carrot|Carrot|41|0.9|9.6|0.2|ve|1 medium=61;1 cup chopped=128|carrots|
onion|Onion|40|1.1|9.3|0.1|ve|1 medium=110;1 tbsp chopped=10|onions basal|
pepper|Bell pepper|31|1|6|0.3|ve|1 medium=119;1 cup chopped=149|peppers capsicum|
mush|Mushrooms|22|3.1|3.3|0.3|ve|1 cup=70|mushrooms|
zucch|Zucchini / courgette|17|1.2|3.1|0.3|ve|1 medium=196|courgette zucchini kousa|
eggpl|Eggplant, cooked|35|0.8|8.7|0.2|ve|1 cup=99|aubergine eggplant batinjan|
eggpf|Eggplant, fried|150|1.5|10|12|ve|1 slice=30;1 cup=100|fried aubergine eggplant|est
caul|Cauliflower|25|1.9|5|0.3|ve|1 cup=107|cauliflower arnabeet|
gbean|Green beans, cooked|35|1.9|7.9|0.3|ve|1 cup=125|green beans fasolia|
peas|Peas, cooked|84|5.4|15.6|0.2|ve|1 cup=160;1/2 cup=80|green peas|
avoc|Avocado|160|2|8.5|14.7|fr|1/2 avocado=68;1 avocado=136|avocado|
cabb|Cabbage|25|1.3|5.8|0.1|ve|1 cup shredded=89|cabbage malfouf|
beet|Beetroot, cooked|44|1.7|10|0.2|ve|1 beet=50;1 cup=170|beets beetroot|
garlic|Garlic|149|6.4|33|0.5|ve|1 clove=3|garlic thoom|
aspar|Asparagus|20|2.2|3.9|0.1|ve|5 spears=80|asparagus|
brus|Brussels sprouts, cooked|36|2.6|7.1|0.5|ve|1 cup=156|sprouts|
celery|Celery|16|0.7|3|0.2|ve|1 stalk=40|celery|
pars|Parsley|36|3|6.3|0.8|ve|1 cup=60;1 tbsp=4|parsley bakdounis|
squash|Butternut squash / pumpkin, baked|40|0.9|10.5|0.1|ve|1 cup=205|pumpkin squash|
okra|Okra, cooked|22|1.9|4.5|0.2|ve|1 cup=160|okra bamia|
mixveg|Mixed vegetables, cooked|65|2.9|13|0.2|ve|1 cup=182;1 portion=80|frozen veg mixed vegetables|
grveg|Grilled vegetables (with oil)|80|1.5|7|5.5|ve|1 cup=150|roasted vegetables|est
salad|Mixed salad (no dressing)|20|1.2|4|0.2|ve|1 side bowl=150;1 large bowl=250|salad garden side salad|
vegsp|Vegetable soup|40|1.5|6.5|1|wo|1 bowl=300|minestrone vegetable soup|est
tomsp|Tomato soup|55|1.5|8|2|wo|1 bowl=300|tomato soup|est
chksp|Chicken noodle soup|36|2.5|4|1|wo|1 bowl=300|chicken soup|est
apple|Apple|52|0.3|13.8|0.2|fr|1 medium=182;1 small=150|apples tuffah|
banana|Banana|89|1.1|22.8|0.3|fr|1 medium=118;1 large=136;1 small=101|bananas mouz|
orange|Orange|47|0.9|11.8|0.1|fr|1 medium=131|oranges burtuqal|
mand|Mandarin / clementine|53|0.8|13.3|0.3|fr|1 fruit=74|clementine tangerine satsuma|
grape|Grapes|69|0.7|18.1|0.2|fr|1 cup=151;10 grapes=50|grapes inab|
straw|Strawberries|32|0.7|7.7|0.3|fr|1 cup=152;1 berry=12|strawberry|
blueb|Blueberries|57|0.7|14.5|0.3|fr|1 cup=148;1 handful=50|blueberry berries|
rasp|Raspberries|52|1.2|11.9|0.7|fr|1 cup=123|raspberry berries|
water|Watermelon|30|0.6|7.6|0.2|fr|1 cup=152;1 wedge=286|watermelon batikh|
melon|Melon (cantaloupe)|34|0.8|8.2|0.2|fr|1 cup=160;1 wedge=100|cantaloupe melon shammam|
mango|Mango|60|0.8|15|0.4|fr|1 cup=165;1 mango=200|mango|
pine|Pineapple|50|0.5|13.1|0.1|fr|1 cup=165;1 slice=85|pineapple ananas|
pear|Pear|57|0.4|15.2|0.1|fr|1 medium=178|pears|
peach|Peach / nectarine|39|0.9|9.5|0.3|fr|1 medium=150|peach nectarine|
plum|Plum|46|0.7|11.4|0.3|fr|1 plum=66|plums|
kiwi|Kiwi|61|1.1|14.7|0.5|fr|1 kiwi=75|kiwifruit|
pomeg|Pomegranate seeds|83|1.7|18.7|1.2|fr|1/2 cup=87;1 pomegranate (seeds)=175|pomegranate rumman|
fig|Figs, fresh|74|0.8|19.2|0.3|fr|1 medium=50|figs teen|
figd|Figs, dried|249|3.3|63.9|0.9|fr|1 fig=8;5 figs=40|dried figs|
apric|Apricot|48|1.4|11.1|0.4|fr|1 apricot=35|apricots mishmish|
aprid|Apricots, dried|241|3.4|62.6|0.5|fr|1 piece=7;5 pieces=35|dried apricots|
raisin|Raisins|299|3.1|79.2|0.5|fr|1 small box=28;1 tbsp=10|raisins sultanas zbib|
prune|Prunes|240|2.2|63.9|0.4|fr|1 prune=10|prunes dried plums|
cherry|Cherries|63|1.1|16|0.2|fr|1 cup=138;10 cherries=70|cherries|
grapef|Grapefruit|42|0.8|10.7|0.1|fr|1/2 grapefruit=123|grapefruit|
ojuice|Orange juice|45|0.7|10.4|0.2|dr|1 glass (250 ml)=250;1 cup=248|orange juice oj asir|ml
ajuice|Apple juice|46|0.1|11.3|0.1|dr|1 glass (250 ml)=250|apple juice|ml
smooth|Fruit smoothie|55|0.8|13|0.3|dr|1 cup=240;1 large cup=450|smoothie|ml|est
cola|Cola / soft drink (regular)|42|0|10.6|0|dr|1 can (330 ml)=330;1 US can (355 ml)=355;1 bottle (500 ml)=500|coke pepsi soda fizzy drink soft drink sprite fanta|ml
dcola|Diet soft drink|0|0|0|0|dr|1 can (330 ml)=330;1 bottle (500 ml)=500|diet coke zero pepsi max soda|ml
lemon|Lemonade (sweetened)|40|0|10.4|0|dr|1 glass (250 ml)=250|lemonade limonada|ml
itea|Iced tea (sweetened)|35|0|8.7|0|dr|1 bottle (500 ml)=500;1 glass=250|ice tea|ml
coco|Coconut water|19|0.7|3.7|0.2|dr|1 cup=240;1 carton (330 ml)=330|coconut water|ml
energy|Energy drink|45|0.4|11|0|dr|1 can (250 ml)=250;1 large can (500 ml)=500|red bull monster energy|ml
sports|Sports drink|25|0|6|0|dr|1 bottle (500 ml)=500|gatorade powerade isotonic|ml
pshake|Protein shake, ready-to-drink|48|9|2|0.5|dr|1 bottle (330 ml)=330;1 carton (250 ml)=250|protein drink shake|ml
coffee|Coffee, black / espresso / americano|2|0.3|0|0|dr|1 cup=240;1 espresso=30|coffee americano espresso black coffee|ml
latte|Latte (semi-skimmed milk)|40|2.7|4|1.5|dr|small (12 oz)=355;medium (16 oz)=473;large (20 oz)=590|latte flat white cafe au lait|ml
capp|Cappuccino (whole milk)|31|1.7|2.4|1.6|dr|1 cup=240;medium (16 oz)=473|cappuccino|ml
frapp|Frappuccino / iced blended coffee|80|1.3|13|2.5|dr|medium (16 oz)=473;large (24 oz)=700|frappe frappuccino iced coffee|ml|est
teamk|Tea with milk & sugar|16|0.4|3|0.3|dr|1 mug=250|tea chai karak|ml
tea|Tea, black / green (no sugar)|1|0|0.2|0|dr|1 mug=250|tea green tea herbal|ml
hchoc|Hot chocolate (with milk)|77|3.5|10.7|2.3|dr|1 mug=250|hot cocoa|ml
beer|Beer, regular|43|0.5|3.6|0|dr|1 can (330 ml)=330;1 pint (568 ml)=568;1 bottle (500 ml)=500|beer lager ale|ml|alc
wine|Wine (red or white)|84|0.1|2.6|0|dr|1 glass (150 ml)=150;1 large glass (250 ml)=250|wine red white rose|ml|alc
spirit|Spirits (vodka, whisky, gin)|231|0|0|0|dr|1 shot (40 ml)=40|vodka whisky whiskey gin rum arak|ml|alc
waterd|Water|0|0|0|0|dr|1 glass=250|water|ml
mchoc|Milk chocolate|535|7.7|59.4|29.7|sn|1 square=7;1 small bar=45|chocolate bar|
dchoc|Dark chocolate (70-85%)|598|7.8|45.9|42.6|sn|1 square=10;1/4 bar=25|dark chocolate|
candy|Candy bar (e.g. Snickers)|488|7.5|60|24|sn|1 bar=50;1 fun size=20|snickers mars twix bar|
gummy|Gummy sweets|343|6.9|77|0.1|sn|10 pieces=22;1 small bag=50|gummies jelly sweets haribo candy|
chips|Potato chips / crisps|536|7|53|35|sn|1 small bag=28;1 handful=15;1 large bag=150|crisps chips lays|
tchips|Tortilla chips|499|7|63|24|sn|1 handful=20;1 serving=28|nachos chips doritos|
pretz|Pretzels|380|10|80|2.6|sn|1 handful=30|pretzels|
popc|Popcorn, air-popped|387|12.9|77.8|4.5|sn|1 cup=8;1 small bag=25|popcorn|
cookie|Chocolate chip cookie|488|4.9|64|24|sn|1 cookie=15;1 large bakery cookie=60|biscuit cookie|
digest|Digestive biscuit|480|7|63|22.3|sn|1 biscuit=15|digestives biscuits tea biscuit|
donut|Doughnut, glazed|425|5.7|51|22|sn|1 doughnut=55|donut krispy kreme|
muffin|Muffin (bakery, blueberry)|375|5|51|17|sn|1 bakery muffin=115;1 mini muffin=30|muffin cupcake|
brown|Brownie|440|5|55|23|sn|1 piece=60|brownie|est
cake|Chocolate cake (with frosting)|367|4.1|54.6|16.4|sn|1 slice=80|cake gateau birthday cake|
chees|Cheesecake|321|5.5|25.5|22.5|sn|1 slice=110|cheesecake|
apie|Apple pie|265|2.4|37|12.5|sn|1 slice=125|pie|
granb|Granola / cereal bar|420|6|66|15|sn|1 bar=28|cereal bar nature valley|
pbar|Protein bar|360|33|35|11|sn|1 bar (60 g)=60;1 bar (45 g)=45|protein bar quest grenade|
honey|Honey|304|0.3|82.4|0|fa|1 tsp=7;1 tbsp=21|honey asal|
sugar|Sugar|387|0|100|0|fa|1 tsp=4;1 cube=4;1 tbsp=12|sugar sukkar|
jam|Jam|278|0.4|68.9|0.1|fa|1 tbsp=20;1 tsp=7|jam jelly marmalade|
nutel|Chocolate hazelnut spread (e.g. Nutella)|539|6.3|57.5|30.9|fa|1 tbsp=19;1 tsp=6|nutella|
oil|Olive oil / vegetable oil|884|0|0|100|fa|1 tsp=4.5;1 tbsp=13.5;1 drizzle=5|olive oil zeit cooking oil sunflower oil|
mayo|Mayonnaise|680|1|0.6|75|fa|1 tbsp=14;1 tsp=5|mayo|
mayol|Mayonnaise, light|263|0.7|7.7|25.5|fa|1 tbsp=15|light mayo|
ketch|Ketchup|101|1|27.4|0.1|fa|1 tbsp=17;1 sachet=10|ketchup tomato sauce|
must|Mustard|60|3.7|5.8|3.3|fa|1 tsp=5|mustard|
bbq|BBQ sauce|172|0.8|40.8|0.6|fa|1 tbsp=17|barbecue sauce|
soy|Soy sauce|53|8.1|4.9|0.6|fa|1 tbsp=16|soy sauce|
hots|Hot sauce|11|0.5|1.8|0.4|fa|1 tsp=5|chili sauce tabasco sriracha harissa|
vina|Vinaigrette (oil & vinegar)|449|0|2.5|50|fa|1 tbsp=16;2 tbsp=32|salad dressing italian dressing lemon oil|
ranch|Ranch / creamy dressing|430|1|6|45|fa|1 tbsp=15;2 tbsp=30|caesar dressing creamy|
pesto|Pesto|450|5|6|45|fa|1 tbsp=16|pesto|est
marin|Tomato pasta sauce|50|1.4|8|1.5|fa|1/2 cup=125|marinara tomato sauce arrabbiata|
salsa|Salsa|36|1.5|7|0.2|fa|2 tbsp=32|salsa|
guac|Guacamole|150|1.9|8.5|13.5|fa|2 tbsp=30;1 side=60|guacamole|
cburg|Cheeseburger (fast food, single)|263|13.2|28|11.4|ff|1 cheeseburger=114|cheeseburger burger mcdonalds|
bburg|Large burger (e.g. Big Mac / Whopper)|257|11.9|20.5|14|ff|1 burger=220;1 restaurant burger=300|burger big mac whopper quarter pounder|
pizzc|Pizza, cheese|266|11.4|33|9.7|ff|1 slice (large pizza)=107;1 slice (medium pizza)=80|pizza margherita margarita|
pizzp|Pizza, pepperoni|290|12.3|32|12.6|ff|1 slice (large pizza)=110;1 slice (medium pizza)=85|pizza pepperoni meat|
hotdog|Hot dog (with bun)|247|10.6|18.4|14.5|ff|1 hot dog=98|hotdog frankfurter|
burrito|Burrito (chicken, rice, beans, cheese)|190|10|23|6.5|ff|1 restaurant burrito=450;1 small=250|burrito chipotle wrap|est
taco|Taco (beef)|220|10|17|12.5|ff|1 taco=80|tacos|est
quesa|Quesadilla (chicken & cheese)|260|15|20|13.5|ff|1 quesadilla=220|quesadilla|est
nacho|Nachos with cheese|330|8|33|19|ff|1 plate=200|nachos|est
mcmuf|Egg breakfast muffin (e.g. Egg McMuffin)|225|12.3|21.7|9.4|ff|1 sandwich=138|egg mcmuffin breakfast sandwich|
onring|Onion rings|400|4.5|40|25|ff|1 side=90|onion rings|est
slaw|Coleslaw (creamy)|150|1|13|11|ff|1 side=100|coleslaw|est
gbrd|Garlic bread|350|8|42|16.5|wo|1 slice=30|garlic bread|est
sandhc|Ham & cheese sandwich|240|13|25|9.5|wo|1 sandwich=150|sandwich toastie ham cheese|est
sandch|Grilled chicken sandwich|200|15|20|6.5|wo|1 sandwich=200|chicken sandwich|est
sandtu|Tuna mayo sandwich|230|11|23|10.5|wo|1 sandwich=170|tuna sandwich|est
wrapch|Chicken wrap (grilled chicken, salad)|190|12|18|7.5|wo|1 wrap=250|chicken wrap|est
caesar|Chicken Caesar salad (with dressing)|150|10|5|10|wo|1 bowl=300|caesar salad|est
spagb|Spaghetti bolognese|140|7|17|4.5|wo|1 plate=350|bolognese pasta meat sauce|est
lasag|Lasagna (meat)|150|8.5|14|6.8|wo|1 portion=250|lasagne|est
macch|Macaroni & cheese|164|6.6|16.5|7.8|wo|1 cup=200|mac and cheese|est
frice|Chicken fried rice|170|7|22|6|wo|1 cup=160;1 takeaway box=400|fried rice egg fried rice|est
padth|Pad Thai (chicken)|170|8|22|6|wo|1 plate=350|pad thai noodles|est
stirf|Stir-fry (chicken & vegetables)|110|11|6|4.5|wo|1 plate=350|stir fry chow mein|est
teri|Teriyaki chicken|165|20|7|6|wo|1 portion=150|teriyaki|est
sroll|Spring roll, fried|245|5|26|13.5|wo|1 roll=50|spring rolls egg roll|est
dumpl|Dumplings (pork, steamed)|200|9|24|7.5|wo|1 dumpling=25;6 dumplings=150|gyoza dim sum momo|est
pho|Pho (beef noodle soup)|55|4|7|1.2|wo|1 bowl=600|pho noodle soup|est
ramen|Ramen (restaurant)|90|4.5|10|3.5|wo|1 bowl=700|ramen tonkotsu noodle soup|est
curry|Chicken curry (e.g. tikka masala)|140|12|5|8|wo|1 portion=300;1 cup=240|tikka masala chicken curry korma|est
butch|Butter chicken|160|11|6|10|wo|1 portion=300|murgh makhani butter chicken|est
biry|Chicken biryani|165|8|22|5|wo|1 plate=350|biryani biriyani|est
dal|Dal (lentil curry)|105|5.5|14|3|wo|1 bowl=250|dal daal dhal tarka|est
samosa|Samosa (vegetable, fried)|260|4.5|30|14|wo|1 samosa=70|samosa|est
`;
function parse() {
  return RAW.trim().split('\n').map(line => {
    const [id, n, k, p, c, f, cat, sv, al = '', ...fl] = line.split('|');
    return { id, n, k: +k, p: +p, c: +c, f: +f, cat, s: sv ? sv.split(';').map(x => { const [l, g] = x.split('='); return [l, +g]; }) : [], al, ml: fl.includes('ml'), est: fl.includes('est'), alc: fl.includes('alc') };
  });
}
export const FOODS = parse();
export const FOOD = Object.fromEntries(FOODS.map(f => [f.id, f]));
