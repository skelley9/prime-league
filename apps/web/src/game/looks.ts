/**
 * How well-known players are drawn (D-204). The record books don't say what
 * anyone looked like, and tones dealt at random drew Hank Aaron and Rickey
 * Henderson as pale white men. So the players people know best are drawn as
 * they looked: everyone here gets the brown half of the palette and dark hair,
 * written down by hand, by Lahman id. Players in the Negro Leagues data don't
 * need a line. Anyone left out gets the middle tone, which claims nothing. If
 * somebody is drawn wrong, this is the place to fix it.
 */
export const BROWN: ReadonlySet<string> = new Set(`
aaronha01 aaronto01 abramcj01 abreubo01 abreujo02 acunaro01 adamewi01 adelljo01 ageeto01 aikenwi01 albieoz01 alcansa01 alfonan01 allendi01 aloufe01
alouje01 alouma01 aloumo01 altmage01 alvaryo01 anderga01 anderma02 anderti01 andruel01 andujjo01 archech01 arozara01 astacpe01 aybarer01 baddoak01
baineha01 bakerdu01 baldwja01 bankser01 barfije01 basske01 batismi01 batteea01 bautife01 baylodo01 bellde01 belleal01 bellge02 belljo02 beltrad01
beltrca01 benitar01 benoijo01 betande01 bettsmo01 bibbyji01 blairpa01 bluevi01 bogaexa01 bondsba01 bondsbo01 bonilbo01 borbope01 bostoda01 bostoly01
bournmi01 boydoi01 bradlja02 bradlmi01 bradlph01 bradlta01 brantmi02 brocklo01 brookhu01 browndo01 brownem01 brownga01 brownje01 brownol02 brutobi01
buforda01 bufordo01 bumbral01 burksel01 burrira01 bushho01 buxtoby01 byrdma01 cabelen01 cabreda01 cainlo01 caldeiv01 camermi01 caminju01 canoro01
cardejo02 carewro01 cartejo01 cartyri01 cashda01 castilu01 castilu02 castrst01 cedence01 cedenro01 cepedor01 cespeyo01 chambch01 chambwe01 chapmar01
chishja01 chourja01 clarkda05 clarkho01 clarkto02 claseem01 claytro01 clemero01 clenddo01 colbena01 coleal01 colemvi01 colonba01 contrjo01 coopece01
cordefr01 covinwe01 cowenal01 crawfca02 crawfjp01 crawfwi01 crispco01 cromawa01 cruzde01 cruzjo01 cruzjo02 cruzne02 cruzon01 cuetojo01 cuylemi01
daniebe02 danieka01 darwibo01 davisal01 davisch01 daviser01 davisra01 davisto02 daviswi02 dawsoan01 delacel01 delgaca01 deshide01 deshide02 devermi01
deverra01 diazya01 dilonmi01 doteloc01 dovalca01 downial01 driesda01 duncama01 dunstsh01 duranjh01 durhale01 durhara01 dyeje01 dysonja01 easleda01
easlemi01 edwarxa01 ellisdo01 encared01 encarju01 evereca01 familje01 feldemi01 felixju01 felizne01 fernato01 fieldce01 fieldpr01 figgich01 floodcu01
floydcl01 fordda01 fostege01 fowlede01 francju01 francma02 francwa01 fuentti01 furcara01 galaran01 gamblos01 gantro01 garciad02 garcija01 garream01
garrra01 gastoci01 gathrjo01 germado01 geronce01 gibsobo01 gilkebe01 glanvdo01 gomezca01 gomezru01 gonzaju03 goodedw01 goodwcu01 goodwto01 gordode01
gordoni01 gordoto01 grandcu01 grantmu01 grayjo03 greenda03 greenhu01 greenle01 greenpu01 greenwi01 gregodi01 griffal01 griffke01 griffke02 grissma02
guerrpe01 guerrvl01 guerrvl02 guilljo01 guzmaju01 gwynnch01 gwynnto01 gwynnto02 hairsje01 hairsje02 hallme01 hamilbi02 hammoje01 harpeto01 harrijo05
harrile01 harrimi04 harriwi01 hartji01 hatchbi01 hawkila01 hayesch01 hayeske01 hechaad01 hendeda01 henderi01 hendest01 hendrel01 hendrge01 hernali01
hernaor01 hernate01 hernawi01 herndla01 herreke01 herreod01 heywaja01 hicksaa01 hicksjo03 hillgl01 hillke01 hintoch01 hislela01 hortowi01 howarry01
howarth01 hudsoor01 huntebr02 hunteto01 jacksau01 jacksbo01 jacksda03 jacksed01 jacksgr01 jacksre01 jacksso01 jamesdi01 janseke01 javieju01 jenkife01
jennide01 jimenel02 jimenub01 johnsal01 johnsch04 johnsla02 johnsla03 johnslo01 jonesad01 jonesan01 jonescl01 jonesja04 jonesma01 jonesru01 jordabr01
jordari02 josefe01 jurrjja01 justida01 kellyro01 kempma01 kendrho01 kingra01 kirklwi01 lacyle01 lametdi01 landrke01 lankfra01 larkiba01 lawrebr01
lawru01 leeca01 leede02 lefloro01 lemonch01 leonaje01 lewisda01 lewisky01 lewisro02 lezcasi01 liriafr01 loftoke01 loneyja01 longte01 lopesda01
lopezhe01 macksh01 maddoel01 maddoga01 madlobi01 mantife01 margoma01 maricju01 marteke01 martest01 martial03 martica04 martile01 martipe02 martira02
mateojo01 matthga01 matthga02 maybejo01 maybejo02 maybica01 mayca01 mayele01 mayle01 mayru01 mcbriba01 mccovwi01 mccraqu01 mccutan01 mcdowod01
mcgeewi01 mcgloly01 mcgrifr01 mckentr01 mclemma01 mcraebr01 mcraeha01 mesajo01 millela02 milneed01 milnejo01 mitchke01 moncayo01 mondera01 mondera02
monrocr01 montafr01 mooredo01 morenom01 morgajo02 morgany01 mosebll01 motagu01 motama01 mottocu01 mullice01 mumphje01 murphdw01 murraed02 nealch01
nixonot01 norrimi01 northbi01 norwowi01 novaiv01 odombl01 ogandal01 oglivbe01 olivato01 oliveal01 olivebo01 oliveda02 ortizda01 otisam01 ozunama01
pagemi02 parkeda01 patteco01 penaal01 penaca01 penato01 pendlte01 peralfr01 perdoge01 perezme01 perezne01 perezpa01 perezsa02 perezto01 perryge01
pettiga01 phillad01 phillbr01 phillto02 piefe01 pierrju01 pinedmi01 pinsova01 pizarju01 polangr01 polanpl01 polonlu01 powelho01 powervi01 priceda01
profaju01 puckeki01 puigya01 raineti01 raineti02 ramiral03 ramirar01 ramirha01 ramirjo01 ramirma02 randlle01 randowi01 redusga01 renteed01 reverbe01
reyesal02 reyesfr01 reyesjo01 reynoha01 reynorj01 rhodear01 riceji01 richage01 richajr01 rijojo01 riverma01 rivermi01 riverru01 roberbi01 roberda07
roberlu01 robinbi02 robinfl01 robinfr02 roblevi01 rodgean01 rodnefe01 rodriju01 rojasme01 rolliji01 rosaram01 rosebjo01 rossty01 roystje01 sabatcc01
samueju01 sanchcr01 sandede02 sandere02 sanguma01 sanomi01 santaca01 santaer01 santibe01 schoojo01 scottge02 scottto01 scottvi01 segurje01 semiema01
severlu01 sheffga01 shelbjo01 sierrru01 simmoan01 singlke01 sirijo01 smithdo02 smithdw01 smithle02 smithlo01 smithma05 smithoz01 smithre06 smithwi02
soriaal01 soriara01 sosasa01 sotogr01 sotoju01 sotoma01 spande01 stantle01 stargwi01 stennre01 stewada01 stewash01 strawda01 stromma01 stubbfr01
tarasto01 tasbywi01 tatisfe01 tatisfe02 taverfr01 taverle01 taverwi01 taylomi02 tayloto02 tejadmi01 templga01 thamema01 thomade01 thomafr04 thompmi02
thornan01 tiantlu01 tolanbo01 tovarce01 tuckemi01 turneje01 upshawi01 uptonbj01 uptonju01 uribeju01 valdefr01 valenel01 valvejo01 vaughgr01 vaughmo01
vealebo01 ventuyo01 versazo01 villajo01 volqued01 wagnele01 walkefl01 walkejo02 walketa01 walkewe01 waltoje01 wardga01 washicl01 washiul01 watsobo01
weeksri01 wellsve01 whitalo01 whitebi03 whitede03 whitefr01 whitero01 whitero02 wiggial01 willibi01 willide03 willido03 williea02 willige02 williwa02
willsbu01 willsma01 wilsodo01 wilsoea01 wilsomo01 wilsopr01 wilsowi02 winfida01 winnihe01 winnma01 winnra01 womacto01 woodja01 woodja03 wrighge03
wynnji01 yeldier01 youngch04 youngde03 youngdm01 younger01 younger03 youngge02
`.trim().split(/\s+/));
