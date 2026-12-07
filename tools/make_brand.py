# Renders the "DYNA SAGE" wordmark to match the original "DOPE SATAN" brand.png:
# geometric sans (Futura), cap height 18px, ~17px gaps between letters, 41px word gap,
# stroke ~0.22 of cap height, #363636 with a faint soft shadow, the "A" of SAGE as a hollow delta.
import sys, math
from PIL import Image, ImageDraw, ImageFont, ImageFilter
S=3; W,H=400*S,48*S
CAP=18*S; GAP=17*S; WORD_GAP=41*S; TOP=15*S
COLOR=(54,54,54,255)
fonts=[ImageFont.truetype('/System/Library/Fonts/Supplemental/Futura.ttc',100,index=i) for i in range(5)]
base=next(f for f in fonts if f.getname()[1]=='Medium')
def glyph(c,size,sw):
    f=base.font_variant(size=size)
    m=Image.new('L',(size*3,size*3),0)
    ImageDraw.Draw(m).text((size,size),c,font=f,fill=255,stroke_width=sw,stroke_fill=255)
    return m.crop(m.getbbox())
# size so that "H" (with stroke) is CAP tall; stroke so stem = 0.22*CAP
SW=2
size=40
while glyph('H',size,SW).height<CAP: size+=1
STEM=glyph('I',size,SW).width
glyphs={c:glyph(c,size,SW) for c in 'DYNSGE'+'A'}
word1=['D','Y','N','A']; word2=['S','Δ','G','E']
DW=int(CAP*15/18)                # delta width, as in the original
NW=int(CAP*14/18)                # flat-topped N, as in the original
def width(c): return DW if c=='Δ' else NW if c=='N' else glyphs[c].width
def wlen(w): return sum(width(c) for c in w)+GAP*(len(w)-1)
total=wlen(word1)+WORD_GAP+wlen(word2)
x=(W-total)//2
layer=Image.new('RGBA',(W,H),(0,0,0,0)); d=ImageDraw.Draw(layer)
def delta(x):
    w=DW; d.polygon([(x,TOP+CAP),(x+w/2,TOP),(x+w,TOP+CAP)],fill=COLOR)
    a=math.atan((w/2)/CAP)                    # half-angle at apex
    t=STEM*0.7
    apex=TOP+t/math.sin(a); base_y=TOP+CAP-t
    half=(base_y-apex)*math.tan(a); cx=x+w/2
    d.polygon([(cx-half,base_y),(cx,apex),(cx+half,base_y)],fill=(0,0,0,0))
for i,word in enumerate((word1,word2)):
    for j,c in enumerate(word):
        if c=='Δ': delta(x)
        elif c=='N':
            v=int(STEM*0.9); d.rectangle([x,TOP,x+v-1,TOP+CAP-1],fill=COLOR); d.rectangle([x+NW-v,TOP,x+NW-1,TOP+CAP-1],fill=COLOR)
            dx=STEM*0.95; d.polygon([(x,TOP),(x+dx,TOP),(x+NW,TOP+CAP),(x+NW-dx,TOP+CAP)],fill=COLOR)
        else:
            g=glyphs[c]; top=TOP+(CAP-g.height) if c not in 'SG' else TOP-(g.height-CAP)//2
            layer.paste(COLOR,(x,top),g)
        x+=width(c)+(GAP if j<len(word)-1 else 0)
    x+=WORD_GAP
alpha=layer.split()[3]
shadow=Image.new('RGBA',(W,H),(54,54,54,0))
shadow.putalpha(alpha.point(lambda a:int(a*0.35)).filter(ImageFilter.GaussianBlur(S*1.2)))
out=Image.alpha_composite(shadow,layer); out.save(sys.argv[1])
print('size',size,'stem',STEM,'cap',CAP,'bbox',out.getbbox())
