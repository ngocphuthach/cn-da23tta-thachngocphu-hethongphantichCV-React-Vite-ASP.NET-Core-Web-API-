"""Deterministic CV quality checklist. No LLM, no personal text returned."""
import re
import unicodedata

VERSION = 'cv-content-rubric-v1'

HEADINGS = {
    'education': (
        'hoc van',
        'education',
        'trinh do hoc van',
        'academic background',
        'hoc van chung chi',
        'bang cap',
    ),
    'skills': (
        'ky nang',
        'skills',
        'technical skills',
        'ky nang chuyen mon',
        'ky nang cong cu',
        'ky nang ky thuat',
        'tech stack',
        'cong nghe',
    ),
    'experience': (
        'kinh nghiem',
        'experience',
        'work experience',
        'professional experience',
        'kinh nghiem lam viec',
        'kinh nghiem thuc te',
    ),
    'projects': (
        'du an',
        'projects',
        'personal projects',
        'du an ca nhan',
        'du an noi bat',
        'du an da tham gia',
    ),
    'objective': (
        'muc tieu',
        'objective',
        'career objective',
        'summary',
        'professional summary',
        'muc tieu nghe nghiep',
        'gioi thieu',
        'tom tat',
    ),
}

_NUMBER_PREFIX_RE = re.compile(r'^\s*(?:\d+(?:\.\d+)*)\s*[.):\-]\s*')
_ROMAN_PREFIX_RE = re.compile(r'^\s*[IVXLCDM]{1,5}\s*[.):\-]\s*')
_DATE_RANGE_SUFFIX_RE = re.compile(
    r'\s*\(\s*(?:19|20)\d{2}\s*(?:[-–—~]|to|den|đến)\s*(?:(?:19|20)\d{2}|present|now|hien\s*tai|hiện\s*tại)\s*\)\s*$',
    flags=re.IGNORECASE,
)


def fold(text):
    return ''.join(
        c for c in unicodedata.normalize('NFKD', text.lower().replace('đ', 'd'))
        if unicodedata.category(c) != 'Mn'
    )


def _normalize_heading_candidate(raw_heading):
    stripped = raw_heading.strip().lstrip('•-*–—·> ').rstrip('•-*–—· ')
    stripped = _NUMBER_PREFIX_RE.sub('', stripped)
    stripped = _ROMAN_PREFIX_RE.sub('', stripped)
    stripped = _DATE_RANGE_SUFFIX_RE.sub('', stripped).strip()
    folded = fold(stripped)
    folded = re.sub(r'\s*(?:&|\bvà\b|\band\b)\s*', ' ', folded)
    return re.sub(r'\s+', ' ', folded).strip()


def split_sections(text):
    sections = {key: '' for key in HEADINGS}
    current = None
    for line in text.splitlines():
        clean = line.strip()
        if not clean:
            continue
        head, sep, body = clean.partition(':')
        candidate_raw = head if sep else clean
        if len(candidate_raw) <= 60:
            normalized = _normalize_heading_candidate(candidate_raw)
            match = next((key for key, aliases in HEADINGS.items() if normalized in aliases), None)
        else:
            match = None

        if match is not None:
            current = match
            if sep and body.strip():
                sections[current] += ' ' + body.strip()
        elif current:
            sections[current] += ' ' + clean.lstrip('•-*–— ').strip()
    return sections


def evaluate_quality(text, sections=None):
    if not isinstance(text, str) or len(text.strip()) < 40:
        return {'version': VERSION, 'score': None, 'criteria': [], 'message': 'Chưa đủ văn bản để đánh giá chất lượng CV.'}
    parts = split_sections(text) if sections is None else {key: str(sections.get(key) or '') for key in HEADINGS}
    checks = []
    def add(code, name, weight, passed, advice):
        checks.append({'code': code, 'name': name, 'weight': weight, 'earned': weight if passed else 0, 'passed': bool(passed), 'advice': advice})
    def has(key, threshold=12):
        return len(parts[key].strip()) >= threshold
    add('skills', 'Mục kỹ năng', 20, has('skills'), 'Liệt kê kỹ năng chuyên môn cụ thể trong một mục riêng.')
    add('education', 'Mục học vấn', 10, has('education'), 'Bổ sung chương trình học, trường hoặc chứng chỉ phù hợp nếu có.')
    add('experience', 'Kinh nghiệm hoặc dự án', 25, has('experience', 30) or has('projects', 30), 'Mô tả ít nhất một kinh nghiệm hoặc dự án: vai trò, công việc và kết quả.')
    add('objective', 'Mục tiêu hoặc giới thiệu', 10, has('objective', 25), 'Viết tóm tắt ngắn về hướng nghề nghiệp và thế mạnh.')
    evidence = fold(parts['experience'] + ' ' + parts['projects'])
    action = re.search(r'\b(built|developed|implemented|designed|tested|deployed|analyzed|managed|created|xay dung|phat trien|trien khai|thiet ke|kiem thu|phan tich|toi uu|quan ly)\b', evidence)
    add('action', 'Mô tả hành động cụ thể', 15, action, 'Dùng động từ mô tả đóng góp thực tế; không thêm thành tích không có thật.')
    # A number with a unit is only a signal of detail, not a verified achievement.
    quantified = re.search(r'\b\d+(?:[.,]\d+)?\s*(?:%|ms\b|giay\b|seconds?\b|users?\b|nguoi dung\b|requests?\b|yeu cau\b|tests?\b|ca kiem thu\b|records?\b|ban ghi\b)', evidence)
    add('specificity', 'Chi tiết định lượng', 10, quantified, 'Nếu có số liệu thật, nêu quy mô hoặc kết quả có thể kiểm chứng.')
    add('readability', 'Các mục có nội dung rõ', 10, sum(has(key) for key in HEADINGS) >= 3, 'Chia văn bản thành ít nhất ba mục dễ nhận biết.')
    return {'version': VERSION, 'score': sum(item['earned'] for item in checks), 'criteria': checks,
            'message': 'Điểm checklist nội dung, không phải Career Fit Score, ATS score hay chứng nhận năng lực. Không đánh giá bố cục hình ảnh.'}
