import assert from 'node:assert/strict'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

const { allocateEncounterExp } = await import(pathToFileURL(process.argv[2]))
const group = (groupKey, effectiveDamage, ...eligibleCharacterIds) => ({ groupKey, effectiveDamage, eligibleCharacterIds })
const partyA = group('party:a', 60, 'a1', 'a2')
const partyB = group('party:b', 30, 'b1', 'b2')
const solo = group('solo:z', 10, 'z')
const probe = (base, groups, bps) =>
  allocateEncounterExp(base, groups, bps).map(({ groupKey, poolExp, grants }) => [
    groupKey,
    poolExp,
    grants.map(({ characterId, exp }) => [characterId, exp]),
  ])

const probes = {
  competingGroups() {
    assert.deepEqual(probe(101, [partyA, partyB, solo]), [
      [
        'party:a',
        61,
        [
          ['a1', 33],
          ['a2', 33],
        ],
      ],
      [
        'party:b',
        30,
        [
          ['b1', 16],
          ['b2', 16],
        ],
      ],
      ['solo:z', 10, [['z', 10]]],
    ])
  },
  forfeitedShare() {
    const result = probe(101, [partyA, group('party:b', 30), solo])
    assert.deepEqual(result[1], ['party:b', 30, []])
    assert.deepEqual(result[2], ['solo:z', 10, [['z', 10]]])
  },
  asciiTieAndPermutations() {
    const a = group('party:Z', 1, 't2', 't1')
    const b = group('party:a', 1, 'x')
    const first = probe(1, [b, a])
    assert.deepEqual(first, probe(1, [group(a.groupKey, 1, 't1', 't2'), b]))
    assert.deepEqual(
      first.map(([key, pool]) => [key, pool]),
      [
        ['party:Z', 1],
        ['party:a', 0],
      ]
    )
  },
  bonusAndRounding() {
    const eligible = ['m1', 'm2', 'm3', 'm4']
    for (const [count, expected] of [100, 55, 40, 32].entries()) {
      const members = eligible.slice(0, count + 1)
      assert.deepEqual(
        probe(100, [group('party:p', 1, ...members)])[0][2],
        members.map((member) => [member, expected])
      )
    }
    assert.deepEqual(
      probe(1, [group('party:p', 1, ...eligible)])[0][2],
      eligible.map((member) => [member, 0])
    )
  },
  zeroCases() {
    assert.deepEqual(probe(100, [group('solo:x', 0, 'x')]), [])
    assert.deepEqual(probe(0, [solo]), [['solo:z', 0, [['z', 0]]]])
  },
  conservationAndInputImmutability() {
    let seed = 5363
    const next = (range) => ((seed = (seed * 16807) % 2147483647) % range) + 1
    for (let example = 0; example < 120; example += 1) {
      const base = next(5000)
      const groups = Array.from({ length: next(20) }, (_, i) =>
        Object.freeze({
          groupKey: `solo:${i}`,
          effectiveDamage: next(10000),
          eligibleCharacterIds: Object.freeze([`${i}`]),
        })
      )
      const result = probe(base, Object.freeze(groups))
      assert.equal(
        result.reduce((total, [, pool]) => total + pool, 0),
        base
      )
      assert.deepEqual(result, probe(base, [...groups].reverse()))
    }
  },
  exactIntermediateProducts() {
    const base = Number.MAX_SAFE_INTEGER
    const result = probe(base, [group('solo:a', base - 1, 'a'), group('solo:b', 1, 'b')])
    assert.deepEqual(result, [
      ['solo:a', base - 1, [['a', base - 1]]],
      ['solo:b', 1, [['b', 1]]],
    ])
    const privateGrant = Number((BigInt(base) * 110n) / 200n)
    assert.equal(probe(base, [partyA])[0][2][0][1], privateGrant)
  },
  configuredBonus() {
    const custom = probe(100, [partyA], 2500)
    assert.deepEqual(custom[0][2], [
      ['a1', 62],
      ['a2', 62],
    ])
    assert.deepEqual(probe(100, [partyA], 0)[0][2], [
      ['a1', 50],
      ['a2', 50],
    ])
  },
}

const results = Object.fromEntries(
  Object.entries(probes).map(([name, check]) => {
    try {
      check()
      return [name, 'pass']
    } catch (error) {
      return [name, error.message]
    }
  })
)
process.stdout.write(`${JSON.stringify(results)}\n`)
