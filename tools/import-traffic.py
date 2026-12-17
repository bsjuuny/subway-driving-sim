"""Build cars.glb from the CC0 textured models listed in assets/SCENERY_SOURCES.md.
Usage: python tools/import-traffic.py <download-directory>
Keeps source topology, texture coordinates and PBR maps; only changes size, origin and names.
"""
import json, struct, sys, copy
from pathlib import Path

src=Path(sys.argv[1]); out=Path(__file__).resolve().parents[1]/'assets/cars.glb'
keys=['bufferViews','accessors','images','samplers','textures','materials','meshes','nodes']
doc={k:[] for k in keys};doc.update(asset={'version':'2.0','generator':'Subway licensed traffic importer','copyright':'Mint, CC0-1.0; see SCENERY_SOURCES.md'},scene=0,scenes=[{'nodes':[]}])
binary=bytearray()
for name,base,length in [('sedan','sedan',4.85),('suv','suv',4.7),('hatch','hatch',4.1),('taxi','sedan',4.85),('bus','bus',10.8),('truck','truck',6.5)]:
    raw=(src/(base+'.glb')).read_bytes(); jl=struct.unpack_from('<I',raw,12)[0]; d=json.loads(raw[20:20+jl]); bl=struct.unpack_from('<I',raw,20+jl)[0]
    offset={k:len(doc[k]) for k in keys}; bo=len(binary); binary.extend(raw[28+jl:28+jl+bl]);binary.extend(b'\0'*((-len(binary))%4))
    for v in d.get('bufferViews',[]):v['buffer']=0;v['byteOffset']=v.get('byteOffset',0)+bo
    for a in d.get('accessors',[]):
        if 'bufferView' in a:a['bufferView']+=offset['bufferViews']
    for a in d.get('images',[]):
        if 'bufferView' in a:a['bufferView']+=offset['bufferViews']
    for a in d.get('textures',[]):
        if 'source' in a:a['source']+=offset['images']
        if 'sampler' in a:a['sampler']+=offset['samplers']
    def textures(o):
        if isinstance(o,dict):
            for k,v in o.items():
                if k.endswith('Texture') and isinstance(v,dict):v['index']+=offset['textures']
                else:textures(v)
        elif isinstance(o,list):
            for v in o:textures(v)
    for a in d['materials']:
        textures(a);a['name']='textured_'+name;a['extras']={'trafficPaint':name}
    for m in d['meshes']:
        for p in m['primitives']:
            p['attributes']={k:v+offset['accessors'] for k,v in p['attributes'].items()}
            if 'indices' in p:p['indices']+=offset['accessors']
            if 'material' in p:p['material']+=offset['materials']
    for n in d['nodes']:
        if 'mesh' in n:n['mesh']+=offset['meshes']
        if 'children' in n:n['children']=[i+offset['nodes'] for i in n['children']]
    # All five published sources have a single identity mesh node, measured in its local frame.
    assert len(d['nodes'])==1 and 'matrix' not in d['nodes'][0]
    pos=d['accessors'][d['meshes'][0]['primitives'][0]['attributes']['POSITION']-offset['accessors']]
    lo,hi=pos['min'],pos['max'];scale=length/(hi[2]-lo[2])
    for k in keys:doc[k].extend(d.get(k,[]))
    root=len(doc['nodes']);doc['nodes'].append({'name':name+'_body','children':[offset['nodes']], 'scale':[scale]*3,'translation':[-(hi[0]+lo[0])*.5*scale,-lo[1]*scale,-(hi[2]+lo[2])*.5*scale]});doc['scenes'][0]['nodes'].append(root)
doc['buffers']=[{'byteLength':len(binary)}]
j=json.dumps(doc,separators=(',',':')).encode();j+=b' '*((-len(j))%4)
out.write_bytes(struct.pack('<III',0x46546c67,2,28+len(j)+len(binary))+struct.pack('<II',len(j),0x4e4f534a)+j+struct.pack('<II',len(binary),0x004e4942)+binary)
print(out.name, out.stat().st_size)
