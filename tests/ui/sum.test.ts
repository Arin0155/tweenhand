import { sum } from '../../src/app/ui/sum.ts'

test('sum reads numbers, units and simple arithmetic', () => {
  expect(['300', '300/2', '-3 + 2*4', '(1+2)*3', '0,5', '50 %', '12.5°', '1.3 s', '20px', '.5', '2--1'].map(sum)).toEqual([300, 150, 5, 9, 0.5, 50, 12.5, 1.3, 20, 0.5, 3])
})
test('sum gives null for anything else', () => {
  expect(['', 'abc', '3+', '(2', '1/0', '2 3', 'alert(1)', '1e999'].map(sum)).toEqual(Array(8).fill(null))
})
