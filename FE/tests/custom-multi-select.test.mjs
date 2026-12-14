import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import ts from 'typescript'
const require=createRequire(import.meta.url)
const source=fs.readFileSync(new URL('../src/components/ui/forms/custom-multi-select.tsx',import.meta.url),'utf8')
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText
function harness(extra={}) {
 const states=[];let cursor=0,changes=[]
 const React={useId:()=> 'control',useRef:()=>({current:null}),useEffect:()=>{},useState:(initial)=>{const index=cursor++;if(!(index in states))states[index]=initial;return [states[index],value=>states[index]=typeof value==='function'?value(states[index]):value]}}
 const deps={'react':React,'react-i18next':{useTranslation:()=>({t:key=>key})},'@/lib/utils':{cn:(...args)=>args.filter(Boolean).join(' ')},'@/components/ui/motion':{useMotion:()=>({current:null})},'@/components/ui/motion/use-popup-presence':{usePopupPresence:open=>open},'@/hooks/useFloatingControl':{useFloatingControl:()=>{}},'lucide-react':{ChevronDown:()=>null}}
 const module={exports:{}};vm.runInThisContext(`(function(module,exports,require){${code}\n})`)(module,module.exports,id=>deps[id]??require(id))
 let props={value:['tax'],options:[{value:'tax',label:'Tax',required:true},{value:'audit',label:'Audit'},{value:'blocked',label:'Blocked',disabled:true}],label:'Fields',...extra,onChange:next=>{changes.push(next);props={...props,value:next}}}
 let tree
 const render=()=>{cursor=0;tree=module.exports.CustomMultiSelect(props);return tree}
 const nodes=()=>{const all=[];const visit=node=>{if(!node||typeof node!=='object')return;if(Array.isArray(node)){node.forEach(visit);return}all.push(node);visit(node.props?.children)};visit(tree);return all}
 const role=key=>nodes().find(node=>node.props?.role===key)
 const key=key=>role('combobox').props.onKeyDown({key,preventDefault(){},stopPropagation(){}})
 render();return {render,role,key,changes,nodes}
}
test('multi-select keeps the popup open while selecting and removing an optional value',()=>{
 const h=harness();h.role('combobox').props.onClick();h.render();let options=h.nodes().filter(n=>n.props?.role==='option');options[1].props.onClick();h.render();assert.deepEqual(Array.from(h.changes[0]),['tax','audit']);assert.equal(h.role('combobox').props['aria-expanded'],true);options=h.nodes().filter(n=>n.props?.role==='option');options[1].props.onClick();assert.deepEqual(Array.from(h.changes[1]),['tax'])
})
test('required and disabled values cannot be removed or changed',()=>{
 const h=harness();h.key('Enter');h.render();const options=h.nodes().filter(n=>n.props?.role==='option');options[0].props.onClick();options[2].props.onClick();assert.equal(h.changes.length,0)
})
test('keyboard navigation selects with Space and Escape closes without submitting',()=>{
 const h=harness();h.key('ArrowDown');h.render();h.key('ArrowDown');h.render();h.key(' ');h.render();assert.deepEqual(Array.from(h.changes[0]),['tax','audit']);h.key('Escape');h.render();assert.equal(h.role('combobox').props['aria-expanded'],false)
})
test('generic validation is linked to its alert and disabled controls ignore keys',()=>{
 const h=harness({error:'Choose one field',disabled:true});assert.equal(h.role('combobox').props['aria-describedby'],'control-error');assert.equal(h.role('alert').props.id,'control-error');h.key('ArrowDown');h.render();assert.equal(h.role('combobox').props['aria-expanded'],false)
})
