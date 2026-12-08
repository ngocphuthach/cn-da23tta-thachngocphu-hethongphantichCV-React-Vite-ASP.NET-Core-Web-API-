# Career Compass — Hệ thống Phân tích CV & Định hướng Nghề nghiệp CNTT

**Career Compass** là nền tảng web full-stack hỗ trợ sinh viên và ứng viên CNTT quản lý CV, trích xuất kỹ năng dựa trên bằng chứng xác thực từ nội dung CV, chấm điểm mức độ phù hợp theo danh mục nghề nghiệp chuẩn hóa, lập lộ trình tự học cá nhân hóa và xuất báo cáo PDF.

---

## 1. Kiến trúc hệ thống

Hệ thống gồm **4 dịch vụ Docker** phối hợp qua mạng nội bộ:

| Dịch vụ | Công nghệ | Vai trò chính | Cổng mặc định |
| :--- | :--- | :--- | :--- |
| `frontend` | React 19, Vite 8, Nginx | Giao diện người dùng, Career Studio, Admin Portal | `http://localhost:5173` |
| `backend` | ASP.NET Core 10 Web API, EF Core, QuestPDF | Xác thực JWT, quản lý CV/Lịch sử, chấm điểm chuẩn, xuất PDF (`/health`, `/ready`) | `http://localhost:5000` |
| `ai-service` | Python 3.12, FastAPI, PyMuPDF, Tesseract OCR | Trích xuất văn bản PDF/DOCX/OCR (`vie+eng`), che PII, gọi LLM trích xuất kỹ năng & so khớp JD, chấm chất lượng CV nội bộ | Nội bộ Docker (`8000`) |
| `sqlserver` | SQL Server 2022 | Lưu trữ người dùng, CV, lịch sử phân tích, danh mục nghề (`CatalogRevision`), `CareerRoadmaps`, `CvQualityAssessments`, audit log | Nội bộ Docker (`1433`) |

> **Data Protection:** Key ring của ASP.NET Core được lưu bền vững tại volume `/app/dataprotection-keys` để token/phiên không bị vô hiệu hóa khi container khởi động lại.

---

## 2. Tính năng & Nguyên tắc thiết kế cốt lõi

### A. Chấm điểm nghề nghiệp tin cậy (`weighted-skills-v3`)
- **AI chỉ trích xuất bằng chứng, Backend giữ quyền tính điểm:** AI Service trích xuất danh sách kỹ năng kèm đoạn trích nguyên văn từ CV đã che thông tin cá nhân (`masked`), tuyệt đối không tự quyết định điểm xếp hạng cuối cùng.
- **Xác minh bằng chứng chống suy diễn (Evidence Verification):** Mọi kỹ năng chỉ được tính điểm (`Verified`) khi đoạn trích xuất hiện thực tế trong CV và không nằm trong câu phủ định (*"chưa có kinh nghiệm..."*), kế hoạch tương lai (*"dự định học..."*) hoặc ngữ cảnh của bên thứ ba (*"giảng viên hướng dẫn..."*). Kỹ năng chỉ nhắc tên không kèm ngữ cảnh hoặc sai ngữ cảnh bị gắn nhãn `Unverified` và **không được cộng điểm**.
- **Nhóm kỹ năng thay thế (`AlternativeSkillGroups` / OR-groups):** Công thức `weighted-skills-v3` hợp nhất các kỹ năng cạnh tranh cùng nhóm (ví dụ: React / Vue.js / Angular, hoặc SQL Server / PostgreSQL / MySQL) thành một tiêu chí tương đương khi vị trí tuyển dụng chứa từ 2 thành viên trở lên trong cùng nhóm, tránh tình trạng trừ oan ứng viên vì chỉ dùng một framework đại diện.
- **Chặn nhầm lẫn liên công nghệ:** Không tự động map chéo `JavaScript -> Java`, `React Native -> React`, `ASP.NET Framework -> ASP.NET Core`.

### B. Career Studio (`/career`)
- **Khám phá nghề & kỹ năng:** Duyệt danh mục chuẩn (`CatalogRevision = 5`: **20 vị trí nghề CNTT**, **118 kỹ năng**, **178 liên kết kỹ năng**, **3 nhóm OR**) kèm trọng số bắt buộc/ưu tiên.
- **Phân tích khoảng cách kỹ năng (Skill Gap):** Đối chiếu kết quả phân tích CV với từng vị trí nghề mục tiêu (hỗ trợ hợp nhất OR-groups đồng bộ với Backend).
- **Lộ trình tự học cá nhân hóa (Learning Roadmap):** Nhóm kỹ năng còn thiếu/chưa xác minh theo 3 giai đoạn (*Nền tảng → Thực hành → Mở rộng*), lưu tiến độ checklist bền vững vào SQL Server (`CareerRoadmaps`).
- **Đánh giá chất lượng nội dung CV (`cv-content-rubric-v1`):** Kiểm tra cấu trúc CV theo rubric tất định nội bộ (không gửi CV tới LLM) và lưu lịch sử đánh giá vào SQL Server (`CvQualityAssessments`).
- **So sánh hai phiên phân tích:** Đối chiếu kỹ năng mới có bằng chứng / không còn bằng chứng; tự động kiểm tra tính tương thích thuật toán (`algorithmVersion`), phiên bản danh mục (`catalogVersion`) và pipeline trước khi tính chênh lệch điểm.
- **Xuất báo cáo PDF & In ấn:** Xuất báo cáo phân tích PDF qua `GET /api/cv-analyses/{analysisId}/pdf` (QuestPDF) hoặc sử dụng chế độ in A4 tối ưu trực tiếp trên trình duyệt.

### C. So khớp JD tuyển dụng & Quản trị (Admin)
- **So khớp JD (`CvJobMatches`):** Đối chiếu CV với tin tuyển dụng doanh nghiệp bằng AI kèm chuẩn hóa bằng chứng.
- **Admin Console:** Quản lý danh mục nghề, kỹ năng, ánh xạ nghề-kỹ năng, `AlternativeSkillGroups`, người dùng, theo dõi trạng thái/thời lượng phân tích và Audit Log.

### D. Giao diện và trải nghiệm
- **Deep Space Career Studio:** giao diện navy công nghệ với cảnh 3D Three.js tải theo nhu cầu, CSS fallback cho thiết bị không hỗ trợ WebGL và hỗ trợ `prefers-reduced-motion`.
- **AI Scanner:** khi bắt đầu phân tích CV, giao diện toàn màn hình phản ánh trạng thái thật từ Backend; không tạo phần trăm tiến độ giả. Khi hoàn tất, hệ thống mở kết quả; khi thất bại, người dùng có thể thử lại.
- **Career Workspace:** biểu đồ trực quan, nhóm kỹ năng tương đương và lộ trình học tập có thể lưu tiến độ.

### E. Bảo mật & Quyền riêng tư
- **Che PII trước khi xử lý AI:** Email, số điện thoại được mask trước khi tạo prompt gửi LLM và không hiển thị trong nhật ký phân tích công khai.
- **Cách ly prompt injection:** Nội dung CV đưa vào LLM luôn được bọc JSON escape trong thẻ `<cv-data-json>` với quy tắc bỏ qua mọi chỉ thị nhúng bên trong CV.
- **Giới hạn OCR an toàn:** Hỗ trợ PDF dạng ảnh/scan qua `pytesseract` (`vie+eng`) với giới hạn số trang và mật độ điểm ảnh để tránh quá tải bộ nhớ; phân biệt rõ lỗi thiếu gói ngôn ngữ (`503`) với file CV hỏng (`400`).

---

## 3. Cấu trúc thư mục chính

```text
.
├── ai-service/               # FastAPI AI & Document Parsing Service (Python)
│   ├── tests/                # Unit & integration tests (unittest)
│   ├── analyzer.py           # Trích xuất PDF/DOCX/OCR, verify bằng chứng, skill normalization
│   ├── cv_quality.py         # Đánh giá chất lượng CV theo rubric nội bộ (không dùng LLM)
│   ├── llm_client.py         # Client Gemini / OpenAI-compatible, giới hạn token, retry ngân sách
│   ├── main.py               # FastAPI endpoints (/analyze, /match-job, /quality-text, /quality-file)
│   └── pii.py                # Che thông tin liên hệ nhạy cảm (email, SĐT)
├── backend/                  # ASP.NET Core 10 Web API (C#)
│   ├── Controllers/          # Auth, Cvs, CvAnalyses (+ PDF), CareerTools, AdminCatalog, Admin...
│   ├── Data/                 # ApplicationDbContext
│   ├── Entities/             # Entities EF Core (Users, CVs, CVAnalyses, Jobs, AlternativeSkillGroups...)
│   ├── Migrations/           # Toàn bộ 7 EF Core Migrations
│   └── Services/             # CareerScoringService (v3), CareerReportPdfGenerator, CatalogAdminService...
├── backend.Tests/            # Unit & integration tests cho .NET API (xUnit + InMemory/SQLite)
├── frontend/                 # React 19 + Vite 8 + CSS Architecture
│   ├── src/                  # Pages, components, services, utils (careerTools.mjs, analysisNormalization.mjs)
│   └── tests/                # Node test suite cho scoring normalization & career tools
├── docs/
│   ├── catalog/              # career-catalog.json & career-catalog-import.sql
│   ├── evaluation/           # evaluation-cases.json (bộ kiểm thử đánh giá)
│   └── reports/              # final-acceptance-report.md & báo cáo Word đồ án
├── docker-compose.yml        # Cấu hình chạy trọn bộ 4 container
└── README.md
```

---

## 4. Hướng dẫn cài đặt & khởi chạy nhanh

### Yêu cầu
- Docker & Docker Compose v2
- (Tùy chọn phát triển cục bộ) .NET 10 SDK, Python 3.12, Node.js 20+

### Khởi chạy với Docker Compose
1. Tạo `.env` ở thư mục gốc từ `.env.example`, sau đó tự điền các biến Compose cần thiết: `SA_PASSWORD`, `JWT_SIGNING_KEY`, `INTERNAL_API_KEY`, `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, `CORS_ALLOWED_ORIGIN`, `MSSQL_PID`, `MSSQL_PORT` và `VITE_API_BASE_URL`. Không commit `.env` lên Git. Không truyền các khóa hoặc mật khẩu vào lệnh shell.
2. Build và khởi chạy toàn bộ dịch vụ:
   ```bash
   docker compose up -d --build
   ```
3. Kiểm tra trạng thái container và health check:
   ```bash
   docker compose ps
   curl http://localhost:5000/health
   curl http://localhost:5000/ready
   ```
4. Mở trình duyệt tại: `http://localhost:5173`

> **Lưu ý dữ liệu:** Tránh chạy `docker compose down -v` nếu bạn muốn giữ nguyên dữ liệu SQL Server, file CV tải lên và Data Protection keys.

---

## 5. Chạy kiểm thử tự động (Offline — không tốn LLM quota)

### Backend (.NET)
```bash
dotnet build backend/CvAdvisor.Api.csproj
dotnet test --no-build backend.Tests/CvAdvisor.Api.Tests.csproj --verbosity minimal
```

### AI Service (Python)
```bash
cd ai-service
.\venv\Scripts\python.exe -m unittest discover -s tests -v
```

### Frontend (Node tests + oxlint + Vite build)
```bash
npm --prefix frontend test
npm --prefix frontend run lint
npm --prefix frontend run build
```

---

## 6. Giới hạn hiện tại & Phạm vi vận hành

- **Tính năng dùng LLM vs Offline:** Khám phá danh mục, Skill Gap, Lộ trình học, Đánh giá chất lượng CV (`cv-content-rubric-v1`), So sánh kết quả và Xuất PDF đều chạy **không cần gọi LLM**. Riêng tác vụ *Phân tích CV mới* và *So khớp JD tuyển dụng* cần API key LLM hợp lệ trong `.env`.
- **Chất lượng OCR PDF dạng scan:** Độ chính xác trích xuất với file PDF ảnh phụ thuộc độ phân giải bản scan và gói ngôn ngữ `vie+eng`; khuyến khích dùng PDF xuất trực tiếp từ text để đạt kết quả tốt nhất.
- **Định hướng tham khảo:** Điểm phù hợp và rubric chất lượng là công cụ hỗ trợ học tập và hoàn thiện CV dựa trên danh mục chuẩn nội bộ, không thay thế tiêu chí tuyển dụng riêng của từng doanh nghiệp.
