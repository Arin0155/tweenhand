import { newLayers } from '../../catalog/particles.ts'
import { type ActionName, run, tip } from './actions.ts'
import { AddMenu } from './fields.tsx'
import { IconButton, type IconName } from './icons.tsx'
import { placeNew } from './library/add.ts'
import { useApp } from './state.ts'

const TOOLS: [ActionName, IconName][] = [['select', 'select'], ['text', 'text'], ['rect', 'rect'], ['ellipse', 'ellipse'], ['pen', 'pen'], ['picture', 'image'], ['mask', 'mask'], ['hand', 'hand']]
export function Tools() {
  const tool = useApp((s) => s.tool), masking = useApp((s) => s.masking)
  return <div className="tools" role="toolbar" aria-label="Tools">{TOOLS.map(([name, icon]) => <IconButton key={name} icon={icon} tip={tip(name)} on={name === 'mask' ? masking === 'mask' : tool === name} onClick={() => run(name)} />)}<AddMenu icon="particles" tip="Add particles or an adjustment layer" options={newLayers.map((x) => [x.id, x.name])} onPick={(id) => placeNew(id)} /></div>
}
