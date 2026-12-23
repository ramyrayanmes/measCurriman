import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCurriculumMarkdown } from './curriculumMarkdown.js'

const sample = `# Curriculum
| **No. of Credit Hours: 1 Credit** | **Academic Year: 2026–2027** |
| :--- | :--- |
## 1. Course Description
Some **description**.
## 2. Course Objectives
Students will:
* First
  * Nested \`code\`
## 5. Course Content
### Semester One (Autumn)
* One
### Semester Two (Spring)
* Two
## 10. Grading Criteria
| Category | Rationale | Weight | Approx. Items/Year | % per Item |
| :--- | :--- | :--- | :--- | :--- |
| Tests | Assess skills | 50% | 5 | 10% |
## 11. Curriculum Outline — Semester 1
| Month | Calendar Disruptions & Capacity | Domain / Standard | Learning Objective | Teaching Strategies | Materials & Resources | Assignments | Method of Evaluation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| September | Trip week | CS.1 | Learn | Practice | Lab | Task | Rubric |
## 13. Notes & Changes
* Existing note
`

test('imports nested lists, semester content, metadata and named table columns', () => {
  const { content, missing } = parseCurriculumMarkdown(sample)
  assert.equal(content.meta.academicYear, '2026–2027')
  assert.equal(content.courseDescription.text, 'Some description.')
  assert.equal(content.courseObjectives.intro, 'Students will:')
  assert.equal(content.courseObjectives.items[0].children[0].text, 'Nested code')
  assert.equal(content.courseContent.semesterTwoItems[0].text, 'Two')
  assert.deepEqual(content.gradingCriteria.rows[0], {
    category: 'Tests', maxGrade: '50%', items: '5', percent: '10%',
  })
  assert.equal(content.curriculumOutlineSemesterOne.rows[0].standard, 'CS.1')
  assert.match(content.notes.text, /Existing note/)
  assert.match(content.notes.text, /Tests — Rationale: Assess skills/)
  assert.match(content.notes.text, /September — Calendar Disruptions & Capacity: Trip week/)
  assert.ok(missing.includes('Learning Outcomes'))
})

test('preserves escaped table pipes and rejects malformed rows', () => {
  const withPipe = sample.replace('Assess skills', 'Understand A\\|B')
  assert.match(parseCurriculumMarkdown(withPipe).content.notes.text, /Understand A\|B/)
  assert.throws(() => parseCurriculumMarkdown(sample.replace('Tests | Assess skills | 50% | 5 | 10%', 'Tests | missing')), /column count/)
  assert.throws(() => parseCurriculumMarkdown(sample.replace(/\| Category[^\n]*\n\| :---[^\n]*\n\| Tests[^\n]*\n/, 'No table\n')), /No Markdown table/)
  assert.throws(() => parseCurriculumMarkdown('# Unrelated document'), /template/)
})
