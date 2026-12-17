"""Photo-derived 341032 desk. See assets/CAB_REFERENCE.md for limits.

All dimensions below are fitted to the existing cab envelope, not surveyed.
Game frame: x left, y up, z forward. Controls retain their simulation IDs.
"""
import math, json, os, bpy
from mathutils import Quaternion
from kit import box, cyl, join, g2b, profile_extrude, mat

PANEL = (math.radians(15), 0, 0)
FACE = (math.radians(-75), 0, 0)
Y, Z = 2.135, 9.12
LAYOUT=json.load(open(os.path.join(os.path.dirname(__file__),'../../assets/cab-layout.json'),encoding='utf8'))

def interior(M):
    p=[]
    def b(n,c,s,m='cabdesk',bevel=.008,rot=None):
        o=box(n,c,s,M[m],bevel,3,rot);p.append(o);return o
    def screw(x,y,z,front=False):
        p.append(cyl('captive_screw',(x,y,z),.0055,.004,'z' if front else 'y',M['steel'],12))
        b('screw_slot',(x,y,z-.003) if front else (x,y+.003,z),(.006,.001,.0015) if front else (.006,.001,.0015),'rubber',0)
    # Raised curved instrument coaming, separate angled fascia and low driving desk.
    b('pedestal',(0,1.46,9.12),(2.87,.60,.58),bevel=.06)
    b('driving_desk',(0,1.855,8.85),(2.87,.09,.91),bevel=.035)
    b('front_wrist_roll',(0,1.825,8.406),(2.78,.052,.052),'rubber',.022)
    profile=[(-1.43,1.89),(-1.43,2.46),(-1.30,2.50),(-.67,2.48),(-.55,2.38),(.55,2.38),(.70,2.48),(1.30,2.50),(1.43,2.46),(1.43,1.89)]
    hood=profile_extrude('instrument_coaming',profile,9.155,9.36,M['cabdesk'])
    bevel=hood.modifiers.new('soft_moulded_edges','BEVEL');bevel.width=.035;bevel.segments=5
    p.append(hood)
    # Independent screw-fastened plates: switch bank, speed display, pressure, TCMS.
    for x,w in [(1.00,.76),(.29,.59),(-.25,.43),(-.91,.78)]:
        b('instrument_fascia',(x,Y,Z),(w,.48,.032),'dark',.007,PANEL)
        for dx in (-w/2+.018,w/2-.018):
            for dy in (-.205,.205):screw(x+dx,Y+dy,Z+dy*.268-.022,True)
    for x,w,key in [(.29,.455,'screen1'),(-.91,.53,'screen2')]:
        b('display_gasket',(x,Y,Z-.023),(w+.044,.375,.018),'rubber',.012,PANEL)
        b('display_lcd',(x,Y,Z-.034),(w,.337,.008),key,.002,PANEL)
    for x in (1.25,1.05,.85):
        b('selector_plate',(x,2.315,9.153),(.14,.11,.012),'cabtrim',.004,PANEL)
        p.append(cyl('selector_collar',(x,2.315,9.13),.035,.018,'z',M['rubber'],32))
    # Fourteen annunciator windows, not twelve startup push-buttons.
    for i,item in enumerate(LAYOUT['annunciators']):
        x=1.30-(i%7)*.093;y=2.135-(i//7)*.085;z=9.085+(y-Y)*.268
        b('annunciator_rim',(x,y,z),(.068,.066,.016),'rubber',.003,PANEL)
        key={'amber':'btn_y','red':'btn_r','green':'btn_g'}[item['color']]
        # Passive lenses: no invented fault signals or fake button actions.
        lens=mat('cab_lens_'+item['color'],{'amber':(.26,.15,.025),'red':(.20,.025,.02),'green':(.025,.18,.055)}[item['color']],0,.40)
        o=box('annunciator_lens',(x,y,z-.010),(.046,.044,.006),lens,.002,3,PANEL);p.append(o)
    # Pressure gauge: machined bezel and recessed glass; canvas supplies live needles.
    for r,depth,key in [(.121,.027,'rubber'),(.111,.030,'steel'),(.105,.033,'dark')]:
        o=cyl('duplex_pressure_bezel',(-.31,2.125,9.075),r,depth,'z',M[key],64);p.append(o)
    # Master controller plate: on the right half of the driving desk.
    b('controller_plate',(-.56,1.909,8.66),(1.13,.022,.48),'cabdesk',.015)
    b('master_gate',(-.34,1.925,8.63),(.076,.009,.365),'rubber',.003)
    for i in range(17):b('gate_bellows',(-.34,1.932,8.47+i*.019),(.068,.006,.008),'dark',.002)
    b('direction_gate',(-.91,1.925,8.63),(.084,.008,.23),'rubber',.003)
    for x in (-1.10,-.02):
        for z in (8.45,8.86):screw(x,1.924,z)
    b('master_left_recess',(-.04,1.925,8.65),(.027,.008,.22),'rubber',.003)
    b('reverser_right_recess',(-1.075,1.925,8.64),(.027,.008,.22),'rubber',.003)
    b('front_door_switch_plate',(.91,1.915,8.50),(.88,.025,.20),'dark',.008)
    # All pushbuttons, rockers and softkeys are independent movable objects.
    # DCS has a raised metal guard in the photograph.
    for x in (1.041,1.119):b('dcs_guard_side',(x,1.969,8.49),(.008,.052,.025),'steel',.004)
    b('dcs_guard_bridge',(1.08,1.997,8.49),(.085,.008,.025),'steel',.004)
    # Dispatch radio / gooseneck microphone, unbranded and without copied photo textures.
    b('dispatch_console',(.85,1.922,8.76),(.76,.055,.38),'dark',.014)
    b('radio_lcd',(.98,1.953,8.83),(.24,.006,.10),'screen2',.002)
    p.append(cyl('microphone_stem',(.72,2.13,8.85),.009,.34,'y',M['rubber'],16))
    p.append(cyl('microphone_head',(.72,2.30,8.85),.036,.047,'z',M['dark'],32))
    for i in range(-4,5):
        for j in range(-4,5):
            if i*i+j*j<17:p.append(cyl('mic_perforation',(.72+i*.007,2.30+j*.007,8.824),.0015,.002,'z',M['steel'],6))
    # Side photograph: secondary switch panels and a paper holder, no hanging telephone.
    b('left_wing_panel',(1.385,2.10,8.81),(.09,.39,.36),'dark',.014)
    b('paper_holder',(1.19,2.75,9.00),(.34,.28,.025),'rubber',.008)
    b('paper_stack',(1.19,2.75,8.984),(.29,.235,.006),'cab',.002)
    for x in (1.04,1.34):
        for y in (2.68,2.82):b('paper_clip',(x,y,8.977),(.017,.026,.006),'steel',.002)
    for x in (-1.03,.95):
        b('access_cover',(x,1.50,8.817),(.55,.38,.012),'cabdesk',.01)
        for dx in (-.25,.25):
            for y in (1.34,1.66):screw(x+dx,y,8.805,True)
        for i in range(6):b('vent',(x,1.40+i*.025,8.804),(.35,.008,.006),'rubber',.002)
    # Warm off-white lining, window seals, blind roller, handles and side door hardware.
    for s in (-1,1):
        b('wall_lining',(s*1.47,1.62,8.25),(.06,.88,2.0),'cab',.02)
        b('pillar',(s*1.38,2.77,9.28),(.16,1.28,.15),'cab',.04,(math.radians(-18),0,0))
        b('window_rubber',(s*1.28,2.78,9.30),(.028,1.24,.032),'rubber',.012,(math.radians(-18),0,0))
        for z in (7.64,8.27):
            b('side_door_frame',(s*1.443,2.38,z),(.034,1.29,.04),'steel',.015)
            b('side_window_seal',(s*1.423,2.40,z),(.022,1.17,.018),'rubber',.007)
        for y in (1.77,3.00):b('side_frame_rail',(s*1.44,y,7.955),(.035,.045,.65),'steel',.014)
        b('door_latch',(s*1.40,1.88,8.24),(.05,.12,.035),'steel',.008)
        for y in (1.89,2.77):b('door_hinge',(s*1.427,y,7.67),(.046,.11,.04),'steel',.007)
    b('ceiling',(0,3.62,8.15),(2.98,.05,1.9),'cab',.02)
    b('header',(0,3.43,9.05),(2.94,.16,.30),'cab',.04)
    b('ceiling_light',(0,3.585,8.1),(.5,.02,.18),'lamp',.01)
    p.append(cyl('blind_roller',(0,3.32,9.02),.03,2.45,'x',M['rubber'],24))
    b('sun_blind',(0,3.245,9.03),(2.43,.12,.012),'dark',.004)
    b('blind_pull',(1.20,3.11,9.02),(.008,.30,.008),'rubber',.003)
    # CCTV is a game overlay opened with G; not an invented physical monitor.
    b('seat_base',(-.22,1.65,7.85),(.52,.12,.5),'seatcab',.05)
    b('seat_back',(-.22,2.05,7.58),(.5,.7,.1),'seatcab',.05)
    p.append(cyl('seat_pedestal',(-.22,1.37,7.85),.05,.42,'y',M['steel'],16))
    b('floor',(0,1.17,8.4),(2.97,.03,2.3),'rubber',.002)
    for z in [7.5+i*.045 for i in range(36)]:b('floor_rib',(0,1.187,z),(2.8,.002,.009),'dark',0)
    # Right TCMS face angles inward in the frontal reference photograph.
    pivot=g2b(-.52,Y,Z);turn=Quaternion((0,0,1),math.radians(-18))
    for o in p:
        x,y,z=o.location.x,o.location.z,-o.location.y
        if x<-.50 and 1.94<y<2.40 and 9.02<z<9.25:
            o.location=pivot+turn@(o.location-pivot)
            o.rotation_euler=(turn@o.rotation_euler.to_quaternion()).to_euler()
    return p

def relocate(controls, M):
    result=[]
    # Keep only independently identified physical controls. Legacy actions remain in G panel.
    for o in controls:
        if o.name in ('ctl_mc','ctl_rev','ctl_key','btn_eb'):result.append(o)
        else:bpy.data.objects.remove(o,do_unlink=True)
    for name,key in [('btn_dcs','btn_r'),('btn_rdos1','btn_g'),('btn_rdos2','btn_g')]:
        capmat=mat('cab_push_'+key,(.48,.12,.11) if key=='btn_r' else (.07,.36,.24),0,.42)
        cap=cyl('push_cap',(0,.002,0),.029,.012,'y',capmat,48)
        rim=cyl('push_rim',(0,-.005,0),.037,.010,'y',M['steel'],48)
        result.append(join(name,[cap,rim]))
    for name in ('B','N','P'):
        result.append(cyl('lamp_'+name,(0,0,0),.012,.008,'y',M['dark'],32))
    present={o.name for o in result}
    for name,spec in LAYOUT['controls'].items():
        if name in present:continue
        shape=spec.get('shape','round')
        color=spec.get('color',(.035,.045,.05) if shape in ('rocker','selector','softkey') else (.52,.46,.23) if name.startswith('btn_spare') else (.36,.38,.36))
        capmat=mat('interactive_'+name,color,0,.40)
        if shape=='selector': parts=[box('knob',(0,.002,0),(.025,.025,.065),capmat,.008,3)]
        elif shape=='rocker': parts=[box('rocker',(0,.002,0),(.052,.018,.033),capmat,.004,3),box('rim',(0,-.009,0),(.063,.006,.044),M['steel'],.003,3)]
        elif shape in ('square','radio','softkey'):
            w,l={'square':(.058,.036),'radio':(.048,.024),'softkey':(.023,.021)}[shape]
            parts=[box('cap',(0,.003,0),(w,.012,l),capmat,.003,3),box('rim',(0,-.005,0),(w+.008,.006,l+.008),M['rubber'],.002,3)]
        else:
            r=.029 if name.startswith('btn_spare') else .018
            parts=[cyl('cap',(0,.002,0),r,.012,'y',capmat,40),cyl('rim',(0,-.005,0),r+.006,.008,'y',M['steel'],40)]
        result.append(join(name,parts))
    for o in result:
        spec=LAYOUT['controls'][o.name]
        o.location=g2b(*spec['position']);o.rotation_euler=(0,-math.pi/2,0) if spec.get('surface')=='left' else FACE if spec.get('face') else (0,0,0)
        if spec.get('yaw'):o.rotation_euler=(Quaternion((0,0,1),math.radians(spec['yaw']))@o.rotation_euler.to_quaternion()).to_euler()
    return result
