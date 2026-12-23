// Imports the school's numbered Markdown curriculum specification.
const SECTION_NAMES = [
  'Course Description', 'Course Objectives', 'Learning Outcomes', 'Course Materials',
  'Course Content', 'Teaching Methods', 'List of Projects', 'List of Trips',
  'List of Internships', 'Grading Criteria', 'Curriculum Outline', 'Curriculum Outline', 'Notes',
]

function plain(value) {
  return value.replace(/<br\s*\/?>/gi, '\n')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s).,:;!?])/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\\([\\`*_[\]{}()#+.!|>-])/g, '$1')
    .trim()
}

function cells(line) {
  const result = []
  let cell = ''
  let escaped = false
  let code = false
  const text = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  for (const char of text) {
    if (escaped) { cell += `\\${char}`; escaped = false }
    else if (char === '\\') escaped = true
    else if (char === '`') { code = !code; cell += char }
    else if (char === '|' && !code) { result.push(plain(cell)); cell = '' }
    else cell += char
  }
  if (escaped) cell += '\\'
  result.push(plain(cell))
  return result
}

function linesWithoutSeparators(lines) {
  return lines.filter(line => line.trim() && !/^\s*[-*_]{3,}\s*$/.test(line))
}

function readList(lines, hasIntro = false) {
  const items = []
  const stack = [items]
  const intro = []
  let previousDepth = -1
  let started = false
  for (const line of linesWithoutSeparators(lines)) {
    const match = line.match(/^(\s*)(?:[-+*]|\d+[.)])\s+(.+)$/)
    if (!match && hasIntro && !started) {
      intro.push(plain(line))
      continue
    }
    const text = plain(match ? match[2] : line)
    if (!text) continue
    started = true
    const requested = match ? Math.floor(match[1].replace(/\t/g, '  ').length / 2) : 0
    const depth = Math.min(requested, previousDepth + 1, 3)
    const node = { text, children: [] }
    stack[depth].push(node)
    stack[depth + 1] = node.children
    previousDepth = depth
  }
  return { intro: intro.join('\n'), items }
}

function readTable(lines, sectionName, mapping, notes) {
  const tableLines = lines.filter(line => /^\s*\|/.test(line))
  if (!tableLines.length) throw new Error(`No Markdown table found in ${sectionName}.`)
  if (tableLines.length < 2 || !cells(tableLines[1]).every(c => /^:?-{3,}:?$/.test(c))) {
    throw new Error(`Invalid Markdown table in ${sectionName}.`)
  }
  const headers = cells(tableLines[0])
  const keys = headers.map(header => mapping.find(([pattern]) => pattern.test(header))?.[1] ?? null)
  if (new Set(keys.filter(Boolean)).size !== keys.filter(Boolean).length) {
    throw new Error(`Duplicate mapped columns in ${sectionName}.`)
  }
  const rows = []
  for (const line of tableLines.slice(2)) {
    const values = cells(line)
    if (values.length !== headers.length) throw new Error(`Invalid column count in ${sectionName}.`)
    const row = {}
    values.forEach((value, i) => { if (keys[i]) row[keys[i]] = value })
    if (Object.values(row).some(Boolean)) rows.push(row)
    values.forEach((value, i) => {
      if (!keys[i] && value) notes.push(`${sectionName} — ${values[0] || 'Row'} — ${headers[i]}: ${value}`)
    })
  }
  const other = linesWithoutSeparators(lines.filter(line => !/^\s*\|/.test(line)))
  if (other.length) notes.push(`${sectionName}:\n${other.map(plain).join('\n')}`)
  return rows
}

const GRADING = [
  [/^category$/i, 'category'],
  [/^(maximum grade|max\.? grade|weight|percentage)$/i, 'maxGrade'],
  [/^(approx(?:imate)?\.?\s*(?:no\.?\s*of\s*)?items(?:\/year)?|items)$/i, 'items'],
  [/^(grade\s*)?%\s*per\s*(assignment|item)$/i, 'percent'],
]
const OUTLINE = [
  [/^month\b/i, 'month'],
  [/^(domain|standard|big idea)/i, 'standard'],
  [/^learning objective/i, 'objective'],
  [/^teaching strateg/i, 'strategies'],
  [/^materials/i, 'materials'],
  [/^assignments/i, 'assignments'],
  [/^(method of )?evaluation/i, 'evaluation'],
]

export function parseCurriculumMarkdown(text) {
  const sections = new Map()
  const top = []
  let section = null
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const heading = line.match(/^##\s+(\d+)\.\s+(.+)$/)
    if (heading) {
      const number = Number(heading[1])
      if (number < 1 || number > SECTION_NAMES.length ||
          !heading[2].toLowerCase().startsWith(SECTION_NAMES[number - 1].toLowerCase())) {
        throw new Error(`Unrecognized curriculum section: ${heading[2]}`)
      }
      if (sections.has(number)) throw new Error(`Duplicate curriculum section: ${number}`)
      section = number
      sections.set(number, [])
    } else if (section) sections.get(section).push(line)
    else top.push(line)
  }
  if (sections.size < 3) throw new Error('This does not look like the numbered Markdown curriculum template.')
  const get = number => sections.get(number) ?? []
  const notes = []
  const meta = {}
  for (const line of top.filter(line => /^\s*\|/.test(line))) {
    for (const cell of cells(line)) {
      let match
      if ((match = cell.match(/^no\.?\s*of\s*credit hours:\s*(.*)$/i))) meta.creditHours = match[1]
      else if ((match = cell.match(/^annual instruction:\s*(.*)$/i))) meta.hoursPerWeek = match[1]
      else if ((match = cell.match(/^academic year:\s*(.*)$/i))) meta.academicYear = match[1]
    }
  }

  const semesters = [[], []]
  const titles = ['Semester One', 'Semester Two']
  let semester = 0
  for (const line of get(5)) {
    const heading = line.match(/^###\s+Semester\s+(One|Two|1|2)\b(.*)$/i)
    if (heading) {
      semester = /^(two|2)$/i.test(heading[1]) ? 1 : 0
      titles[semester] = plain(`Semester ${heading[1]}${heading[2]}`)
    } else semesters[semester].push(line)
  }

  const grading = sections.has(10) ? readTable(get(10), 'Grading Criteria', GRADING, notes) : []
  const one = sections.has(11) ? readTable(get(11), 'Curriculum Outline — Semester 1', OUTLINE, notes) : []
  const two = sections.has(12) ? readTable(get(12), 'Curriculum Outline — Semester 2', OUTLINE, notes) : []
  const originalNotes = linesWithoutSeparators(get(13)).map(line => plain(line.replace(/^\s*(?:[-+*]|\d+[.)])\s+/, ''))).join('\n')
  const list = number => ({ items: readList(get(number)).items })
  return {
    content: {
      meta,
      courseDescription: { text: linesWithoutSeparators(get(1)).map(plain).join('\n') },
      courseObjectives: readList(get(2), true),
      learningOutcomes: readList(get(3), true),
      courseMaterials: list(4),
      courseContent: {
        semesterOneTitle: titles[0], semesterOneItems: readList(semesters[0]).items,
        semesterTwoTitle: titles[1], semesterTwoItems: readList(semesters[1]).items,
      },
      teachingMethods: list(6), projects: list(7), trips: list(8), internships: list(9),
      gradingCriteria: { rows: grading },
      curriculumOutlineSemesterOne: { rows: one },
      curriculumOutlineSemesterTwo: { rows: two },
      notes: { text: [originalNotes, notes.length ? `Additional imported table information:\n${notes.join('\n')}` : ''].filter(Boolean).join('\n\n') },
    },
    missing: SECTION_NAMES.filter((_, index) => !sections.has(index + 1)),
  }
}
