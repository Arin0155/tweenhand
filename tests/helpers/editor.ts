// Adds scenes to a project as a second program would: node editor.ts <folder> <name> <count>
import { Session } from '../../src/document/store.ts'

const [dir = '', name = '', count = '0'] = process.argv.slice(2), s = await Session.open(dir)
for (let done = 0; done < Number(count); ) {
  await s.refresh()
  try {
    await s.edit([{ op: 'addScene', scene: { id: `${name}${done}`, duration: 1, layers: [] } }], { author: 'user', label: name, revision: s.revision })
    done++
  } catch (e) {
    if (!/project changed/.test((e as Error).message)) throw e
  }
}
