import type { Transition } from '../types.ts'
import { blur } from './blur.ts'
import { lightSweep } from './lightSweep.ts'
import { maskWipe } from './maskWipe.ts'
import { matchMove } from './matchMove.ts'
import { push } from './push.ts'
import { zoomThrough } from './zoomThrough.ts'

export const allTransitions: Transition[] = [push, maskWipe, zoomThrough, blur, lightSweep, matchMove]
