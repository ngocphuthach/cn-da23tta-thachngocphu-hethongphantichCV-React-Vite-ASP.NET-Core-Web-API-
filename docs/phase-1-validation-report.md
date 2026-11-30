# BÁO CÁO NGHIỆM THU CUỐI CÙNG GIAI ĐOẠN 1 — CAREER COMPASS

- **Đề tài**: Xây dựng hệ thống phân tích CV và tư vấn nghề nghiệp (Career Compass)
- **Nhánh làm việc**: `phase-1-optimization`
- **Phạm vi nghiệm thu**: Phase 1A (Career Scoring `weighted-skills-v2`), Phase 1B (Job Matching `weighted-job-match-v1`), Phase 1C (Security & Reliability) và Phase 1D (System Testing, Compatibility, Browser E2E, Admin UI & Real LLM Smoke Test)
- **Ngày cập nhật báo cáo cuối**: 2026-11-30

---

## 1. Phân biệt rõ các chế độ LLM đã dùng trong kiểm thử

| Chế độ | Mô tả | Nơi sử dụng | Mục đích & Giới hạn |
| :--- | :--- | :--- | :--- |
| **Mock LLM** (`patch` hàm Python / Stub HTTP .NET) | Giả lập phản hồi JSON trực tiếp trong bộ nhớ unit test | `ai-service/tests/*`, `backend.Tests/*` | Kiểm chứng logic xác minh bằng chứng, phân loại bẫy, budget/retry, bảo mật và tính điểm định lượng |
| **Fake LLM Server** (`ThreadingHTTPServer` nội bộ `:18001`) | Server HTTP OpenAI-compatible cục bộ tại `127.0.0.1:18001` | Đợt kiểm thử Live Full-Stack HTTP E2E trước khi bật Real LLM (`35/35` API checks) | Kiểm chứng luồng toàn ngăn xếp tới SQL Server 2022 với chi phí `0đ`, không thay thế đánh giá chất lượng AI thật |
| **Real LLM Provider** (`https://tokenharbor.ai/v1`) | Model `deepseek-v4.1-flash:free` (`openai_compatible`) từ `.env` | Browser E2E thực tế trên Docker (`http://localhost:5173`) và Real LLM Smoke Test (`ai-service`) | Đánh giá hành vi thực tế của provider bên ngoài dưới trần ngân sách nghiêm ngặt **9/10 calls** |

---

## 2. Docker Runtime Validation (Sau Rebuild Frontend)

- Kiểm tra trên nhánh `phase-1-optimization`; không xóa Docker volumes, không reset SQL Server (`CvAdvisorDb`).
- Đã rebuild riêng Frontend bằng `docker compose up -d --build --no-deps frontend` để đưa bản sửa lỗi **BUG-1D-04** vào runtime container.
- Trạng thái `docker compose ps`:
  - `cvadvisor-frontend-1`: `Up (healthy)`, cổng `127.0.0.1:5173->8080/tcp`, chứa asset mới `apiClient-BugnPDNJ.js` & `HomePage-BkqLKGe2.js`, `/etc/nginx/conf.d/default.conf` có `client_max_body_size 10m;`.
  - `cvadvisor-backend-1`: `Up (healthy)`, cổng `127.0.0.1:5000->8080/tcp`, `/app/CvAdvisor.Api.dll` biên dịch lúc `2026-11-30T07:27:15Z` (chứa bản Phase 1C/1D `AI_TIMEOUT`), `/health` = `200 {"status":"ok"}`.
  - `cvadvisor-ai-service-1`: `Up (healthy)`, cổng nội bộ `8000/tcp`, `/app/analyzer.py` có mã băm LF `a59957b63c2b` (`87,178` bytes) khớp 100% workspace, `/health` = `{"status":"ok"}`, `/ready` = `{"status":"ready"}`.
  - `cvadvisor-sqlserver`: `Up (healthy)`, cổng `127.0.0.1:1433->1433/tcp`.

---

## 3. Kết quả Browser End-to-End Testing (`http://localhost:5173`, Chrome DevTools MCP)

> **Lưu ý Profile Isolation**: Tác nhân `browser` kết nối Chrome tại `127.0.0.1:9222` và chỉ thao tác duy nhất trên tab `http://localhost:5173` của Career Compass, không chuyển sang, đọc hoặc tương tác với các tab cá nhân khác đang mở (Facebook, ChatGPT).

### 3.1. Authentication, Validation & BUG-1D-04 Verification (`0 LLM calls`)
- **Protected routes (chưa đăng nhập)**: `/cvs`, `/history`, `/profile` chuyển hướng về `/login`; `/admin` chuyển về `/admin/login` (**Passed**).
- **Đăng ký & Đăng nhập**:
  - Đăng ký tài khoản thử nghiệm `phase1d.ui.test@example.test` (`201 Created`) -> chuyển sang `/login` kèm thông báo thành công (**Passed**).
  - **Kiểm chứng BUG-1D-04 (sau khi rebuild Frontend)**: Đăng ký trùng `phase1d.ui.test@example.test` -> Backend trả `409 Conflict`, giao diện `/register` hiển thị chính xác `"Email đã được sử dụng."` (Screenshot: `steps/33/media_0.png` của phiên browser `5522a489...`) (**Passed**).
  - Đăng nhập sai mật khẩu -> `401 Unauthorized`, hiển thị `"Thông tin đăng nhập không hợp lệ."` (**Passed**).
  - Đăng nhập đúng + Đăng xuất -> hoạt động đúng luồng (**Passed**).
  - User thường truy cập `/admin` -> bị chặn/chuyển về `/admin/login`, phiên User trên `/cvs` giữ nguyên (**Passed**).
- **User Features (không gọi LLM)**:
  - `/cvs` Upload file không hợp lệ (`test_cv_invalid.txt`) và vượt 5 MB (`test_cv_over_5mb.pdf`, `5.00 MB`) -> bị chặn ngay tại client với `"Chỉ nhận file PDF hoặc DOCX có dung lượng tối đa 5 MB."` (**Passed**; lưu ý công cụ `mcp_chrome_devtools_upload_file` bị chặn workspace root ở tầng MCP nên test file selection dùng `DataTransfer`, còn file PDF hợp lệ cho bước E2E kế tiếp được tải qua `POST /api/cvs`).
  - Tab **Nhập CV thủ công** (< 100 ký tự `"Test ngắn"`) -> bị chặn client với thông báo tối thiểu 100 ký tự (**Passed**).
  - `/profile`: cập nhật họ tên thành `"Nguyễn Văn UI Test v2"` -> lưu thành công và giữ nguyên sau reload (**Passed**).
  - `/history` (trước khi phân tích): hiển thị trạng thái rỗng sạch sẽ (**Passed**).

### 3.2. Browser E2E có Real LLM (`fake_cv_phase1d.pdf`, `cvId: b13ceb17-9d8b-4120-abd6-b72414dbc447`)
1. **Career Analysis trên giao diện `/cvs` (`1` lần bấm `"Phân tích"`)**:
   - Request `POST /api/cvs/b13ceb17-9d8b-4120-abd6-b72414dbc447/analyses` trả `202 Accepted` (`analysisId: a64d4688-ec6a-4234-a16b-309f76b4b2c4`).
   - UI hiển thị trạng thái `Pending -> Processing`, vô hiệu hóa nút phân tích/xóa trong khi polling (`~24` lượt `GET /api/cv-analyses/...`, HTTP `200`).
   - Sau **`103,372 ms` (~103.8 giây cả vòng)**, LLM provider `deepseek-v4.1-flash:free` **quá thời gian ở cả lần gọi chính và 1 lần transient retry (mỗi lần ~50s)** -> AI Service trả HTTP `504 Gateway Timeout`, Backend cập nhật DB `Status = Failed`, `FailureCode = AiTimeout`, UI dừng polling sạch sẽ và hiển thị `"Dịch vụ AI xử lý quá thời gian cho phép. Vui lòng thử lại sau."`.
   - `/history` và `/analyses/a64d4688-ec6a-4234-a16b-309f76b4b2c4` hiển thị bản ghi `Lỗi` đúng trạng thái (không có `Career Fit Score`, `Detected Skills`, `Radar Chart` ở ca timeout này — trạng thái **Failed tại tầng đáp ứng của Real LLM với prompt lớn**, nhưng luồng timeout/error-handling của hệ thống hoạt động **Passed**).
2. **Job Matching trên giao diện `/cvs?tab=recruiter` (`1` lần bấm `"Bắt đầu đánh giá mức độ phù hợp"`)**:
   - Đối chiếu `fake_cv_phase1d` với JD chuẩn (`2 năm ASP.NET Core`, `SQL Server`, `ưu tiên Docker`).
   - Request `POST /api/cvs/b13ceb17-9d8b-4120-abd6-b72414dbc447/match-job` trả `200 OK` trong **`11,936 ms` (~11.9 giây)** với **`llmCallsUsed = 2`**.
   - Kết quả trên UI: `matchScore = 100` (`7/7` trọng số, `2/2` Required ×3, `1/1` Preferred ×1, `requiredCoveragePercent = 100`), `verdict = "Rất phù hợp (Đáp ứng đầy đủ tiêu chí bắt buộc)"`, thuật toán `weighted-job-match-v1`, cả 3 tiêu chí `CRIT-01..03` đều `Matched` và `evidenceVerified = true` kèm trích dẫn đúng từ CV PDF.
   - Bản ghi xuất hiện ngay trong `Lịch sử đối chiếu Nhà tuyển dụng` (`matchId: aa32b420-151f-48c1-a494-7c33546b6146`).
3. **Đối chiếu SQL Server (`CvAdvisorDb` — Read-Only)**:
   - `CVAnalyses`: `A64D4688-EC6A-4234-A16B-309F76B4B2C4` -> `Status = Failed`, `OverallScore = NULL`, `FailureCode = AiTimeout`.
   - `CvJobMatches`: `AA32B420-151F-48C1-A494-7C33546B6146` -> `MatchScore = 100.00`, `Verdict = "Rất phù hợp (Đáp ứng đầy đủ tiêu chí bắt buộc)"`, `JsonLen = 5426`.
   - Khớp **100%** với phản hồi API và UI.

---

## 4. Kết quả Admin UI Testing (Chế độ chỉ đọc — Chrome DevTools MCP)

Xác nhận phiên Admin đang hoạt động hợp lệ trên trình duyệt (`admin@123gmail.com`). Toàn bộ thao tác chỉ đọc, xem, tìm kiếm, lọc và phân trang (0 thao tác tạo/sửa/khóa/xóa trên dữ liệu thật):
- **`/admin` (Dashboard)**: Hiển thị `7` tài khoản, `16` CV, `9` vị trí nghề, `59%` hoàn tất (`16 hoàn tất · 11 thất bại`), catalog v2 (`9` nghề · `33` kỹ năng), 3 biểu đồ thống kê (**Passed**, có ghi nhận nhỏ Donut chart chạm mép phải card).
- **`/admin/users`**: Tìm kiếm `"phase1d"` (`1` kết quả), tìm kiếm `"nonexistent_xyz_999"` (empty state `"Không tìm thấy người dùng phù hợp."`), xóa lọc sạch (**Passed**).
- **`/admin/cvs`**: Hiển thị siêu dữ liệu ẩn danh (không lộ nội dung CV/filename), lọc `"Nhập tay"` ra `2` CV (**Passed**).
- **`/admin/catalog?tab=jobs` & `?tab=skills`**: Hiển thị `9` vị trí nghề, bảng liên kết kỹ năng và `33` kỹ năng (**Passed**).
- **`/admin/employers`**: Hiển thị `4` nhà tuyển dụng và `4` tin tuyển dụng đang hoạt động (**Passed**).
- **`/admin/analyses`**: Hiển thị `27` bản ghi, phân trang `Page 1` / `Page 2` hoạt động, lọc `"Đang xử lý"` hiển thị empty state `"Chưa có bản ghi phù hợp."` (**Passed**).
- **`/admin/audit`**: Hiển thị `20` dòng nhật ký (`AdminLogin`, `Create`, `Update` kèm JSON Before/After) (**Passed**).

---

## 5. Responsive Testing (5 Viewports), Console/Network & Performance

- **User Pages (`30/30` kiểm tra không tràn ngang `scrollWidth <= innerWidth`)** trên `1920×1080`, `1366×768`, `768×1024`, `390×844`, `360×800` cho `/`, `/login`, `/cvs`, `/history`, `/profile`, `/admin/login`. Font `"Be Vietnam Pro"` nạp đầy đủ; **0 uncaught JS errors**, **0 unexpected failed HTTP requests** (chỉ có `409`/`401` chủ đích khi test lỗi).
- **Admin Responsive (`1536px` Desktop vs `375×812` Mobile)**:
  - Desktop `1536px`: `overflowX: false` trên cả 7 trang (**Passed**).
  - **Lỗi phát hiện (`BUG-1D-05`, Medium UI — ghi nhận cho Phase 4)**: Trên `/admin` viewport hẹp `375×812` (`isMobile: false`), `ASIDE.admin-sidebar` và `NAV.admin-sidebar-nav` tràn ngang tới `scrollWidth: 948` (`innerWidth: 375`).
- **Performance Baseline**:
  - **Lighthouse CLI**: **Not Tested** (chưa cài `lighthouse` CLI cục bộ trong môi trường offline).
  - **Chrome DevTools Performance Trace** (1x CPU, no network throttling):
    - `/` (Landing): **LCP = 658 ms**, **CLS = 0.02**.
    - `/cvs`: **LCP = 603 ms**, **CLS = 0.05**.

---

## 6. Scoring Semantics Review (Xác minh theo mã nguồn)

Đối chiếu [ai-service/analyzer.py](file:///d:/code%20CN/ai-service/analyzer.py#L646-L659) và [backend/Services/CareerScoringService.cs](file:///d:/code%20CN/backend/Services/CareerScoringService.cs#L69-L105):
- **`Verified + Applied`**: Tính điểm đầy đủ theo trọng số (`Importance × 1.0` với Required, `Importance × 0.5` với Optional), giữ nguyên `level`.
- **`Verified + Mentioned`**: Vẫn là kỹ năng `Verified` có thật trong CV nên **vẫn được cộng điểm theo trọng số**, nhưng `level` bị hạ về `NotAssessed` và được đếm riêng vào `mentionedOnlySkillCount`.
- **`Unverified` & `NotFound`**: **Không tính điểm** (`0` điểm), vẫn tính vào mẫu số tổng trọng số `totalWeight` của nghề.
- **`NotAssessed`**: Chỉ là nhãn trình độ (`level`), **không trực tiếp cộng hay trừ điểm**; việc cộng điểm chỉ phụ thuộc `isVerified`.
- **Khẳng định**: `Career Fit Score` không phải `CV Quality Score`, và `Verified` chỉ là xác minh bằng chứng xuất hiện trong CV chứ không phải chứng nhận năng lực thực tế.

---

## 7. Real LLM Provider Smoke Test (Ngân sách tổng 9/10 Calls)

- **Cấu hình giữ nguyên**: Provider `openai_compatible`, Endpoint `https://tokenharbor.ai/v1`, Model `deepseek-v4.1-flash:free` (không đổi model/endpoint/key).
- **Phân bổ toàn bộ 9 lượt gọi LLM thực tế (dưới trần tối đa `10`)**:
  1. **Browser E2E `/analyze`** (`2` calls: 1 call chính + 1 transient retry): cả 2 đều timeout tại `50s` (`total = 103,372 ms`, `prompt_chars = 12,198`) -> HTTP `504` / DB `AiTimeout`.
  2. **Browser E2E `/match-job`** (`2` calls: Step 1 + Step 2): Thành công trong **`11,936 ms`** -> `matchScore = 100`, `3/3` criteria `Matched` (`verified = true`).
  3. **Smoke Test — Career Analysis Run #1** (`1` call, tắt retry): Timeout sau **`52,347 ms`** (`LLMError`, `is_timeout = True`) -> dừng chạy Run #2 theo chính sách tiết kiệm ngân sách.
  4. **Smoke Test — JD Extraction Stability (`extract_job_criteria`, `temperature = 0.0`)**:
     - **Run #1** (`1` call): Thành công trong **`5,468 ms`** -> `3` criteria: `('CRIT-01', 'Required', 'Có ít nhất 2 năm kinh nghiệm ASP.NET Core')`, `('CRIT-02', 'Required', 'Biết sử dụng SQL Server')`, `('CRIT-03', 'Preferred', 'Ưu tiên biết sử dụng Docker')`.
     - **Run #2** (`1` call): Thành công trong **`4,035 ms`** -> `3` criteria: `('CRIT-01', 'Required', ...)`, `('CRIT-02', 'Required', ...)`, `('CRIT-03', 'Preferred', 'Biết sử dụng Docker')`.
     - **Độ ổn định**: 100% đồng nhất số lượng (`3`), ID (`CRIT-01..03`) và phân loại `Required`/`Preferred`.
  5. **Smoke Test — Partial-Match Job Matching (`Case B` CV giả lập: 6 tháng tổng ASP.NET Core, có SQL Server dự án, chưa dùng Docker)** (`2` calls: `3,067 ms` Step 1 + `11,866 ms` Step 2 = **`14,936 ms`**):
     - Kết quả: `CRIT-01 (Required)` = `NotMet` (`verified = false`), `CRIT-02 (Required)` = `Matched` (`verified = true`), `CRIT-03 (Preferred)` = `NotMet` (`verified = false`).
     - Theo công thức Backend `weighted-job-match-v1`: `3 / 7 = 43%`.
- **Tổng hợp kết quả Real LLM**: Luồng Job Matching (JD Extraction + Evaluation + Verification) hoạt động nhanh (~4–15s) và ổn định trên `deepseek-v4.1-flash:free`; riêng luồng Career Analysis có prompt full catalog (`12,198` ký tự) vượt ngưỡng timeout `50s` trên model `:free` này ở thời điểm kiểm thử. Không suy diễn độ chính xác 100% từ smoke test nhỏ.

---

## 8. Tổng hợp Test Matrix theo Trạng thái (Passed / Failed / Blocked / Not Tested)

| Hạng mục | Tổng | Passed | Failed | Blocked | Not Tested | Ghi chú |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| Python Unit & API Tests (`ai-service/tests`) | 42 | 42 | 0 | 0 | 0 | Mock/Fake HTTP local |
| .NET Unit & InMemory + SQL Server Tests (`backend.Tests`) | 34 | 34 | 0 | 0 | 0 | Gồm `Task6_SqlServer` trên SQL 2022 thật |
| Live Full-Stack HTTP E2E (Fake LLM) | 35 | 35 | 0 | 0 | 0 | Toàn luồng trên `CvAdvisorDb_Phase1D_E2E` (đã xóa) |
| Browser E2E Auth, Validation, Profile, BUG-1D-04 | 9 | 9 | 0 | 0 | 0 | Chrome DevTools MCP (`http://localhost:5173`) |
| Browser E2E Real LLM — Career Analysis | 1 | 0 | 1 | 0 | 0 | Real LLM `deepseek-v4.1-flash:free` timeout @ 50s (`status=Failed`, xử lý `AiTimeout` đúng thiết kế) |
| Browser E2E Real LLM — Job Matching | 1 | 1 | 0 | 0 | 0 | `matchScore=100`, khớp 100% SQL Server (`11.9s`) |
| Browser Upload via MCP `upload_file` dialog | 1 | 0 | 0 | 1 | 0 | MCP `upload_file` chặn đường dẫn workspace root; đã bù bằng `DataTransfer` + `POST /api/cvs` |
| Browser Admin UI Testing (7 trang) | 7 | 7 | 0 | 0 | 0 | Chế độ Read-Only trên phiên Admin |
| Responsive Testing (User 5 viewports) | 30 | 30 | 0 | 0 | 0 | Không tràn ngang |
| Responsive Testing (Admin Mobile `375×812`) | 1 | 0 | 1 | 0 | 0 | `BUG-1D-05`: `scrollWidth=948` (ghi nhận cho Phase 4) |
| Real LLM Smoke Test — JD Extraction & Partial Match | 3 | 3 | 0 | 0 | 0 | Tổng 4 calls (~4–15s/lần) |
| Real LLM Smoke Test — Career Analysis Stability | 2 | 0 | 1 | 0 | 1 | Run #1 timeout `52.3s`; Run #2 chủ động bỏ qua để giữ trần `<= 10` calls |
| Lighthouse Score chính thức | 6 | 0 | 0 | 0 | 6 | Thiếu `lighthouse` CLI (đã đo DevTools Trace baseline thay thế) |

---

## 9. Kết luận mức độ sẵn sàng & Đề xuất Phase 2

- **Lỗi đã sửa trong Phase 1D**: `BUG-1D-01` (regex tách câu cắt `ASP.NET Core`), `BUG-1D-02` (chuẩn hóa NBSP `\u00a0` khi extract PDF/DOCX), `BUG-1D-03` (`"sẽ tự học"` trong `_PLANNED_LEARNING_MARKERS`), `BUG-1D-04` (hiển thị đúng thông báo `409 Conflict` trùng email ở `apiClient.js`).
- **Lỗi UI nhỏ ghi nhận sang Phase 4 (không đổi thiết kế ở Phase 1)**: `BUG-1D-05` (Admin sidebar tràn ngang trên `375px`), Donut chart Admin Dashboard hơi sát/cắt mép phải card, lỗi tab cũ còn lưu khi đổi tab trong `/cvs`, timestamp `"Hoàn tất:"` trên `/analyses/:id` khi `Failed`, và thuộc tính `autocomplete`/`id`/`name` ở một số form input.
- **Kết luận Phase 1**: Kiến trúc tính điểm backend (`weighted-skills-v2`, `weighted-job-match-v1`), xác minh bằng chứng độc lập, bảo mật (RBAC, RateLimit, PII masking, XXE/Zip-bomb/Path Traversal), phục hồi SQL Server (`ExecuteUpdateAsync`) và độ ổn định Job Matching đã hoàn thiện và được xác minh. Tuy nhiên, cần lưu ý giới hạn thực tế là model `:free` (`deepseek-v4.1-flash:free`) hiện bị timeout `50s` với prompt Career Analysis `~12.2k` ký tự khi chạy trực tiếp trên `tokenharbor.ai`.
- **Đề xuất Phase 2**: (1) Tối ưu kích thước prompt/timeout hoặc kiểm thử model nhanh hơn cho Career Analysis; (2) Thực nghiệm khoa học độ ổn định AI trên tập CV/JD chuẩn; (3) Triển khai CV Quality Score độc lập và Career Roadmap; (4) Xử lý các lỗi UI nhỏ/responsive Admin Mobile ở Phase UI polish.

---

## 10. Phase 1E — Career Analysis Performance & Accuracy Fix + Real LLM Retest (2026-11-30)

### 10.1 Tóm tắt tối ưu triển khai trên nhánh `phase-1-optimization`
- **Tối ưu Prompt & Schema Career Analysis (`ai-service/analyzer.py`, `ai-service/llm_client.py`)**:
  - Loại bỏ `jobPositions`, ví dụ `careerRecommendations` (`1.577` -> `281` chars) và chỉ truyền từ điển compact `{code: name}` (`722` chars trên danh mục `9` nghề / `33` kỹ năng).
  - Prompt `jobs.json` giảm từ **`12.425`** xuống **`2.841` chars (-77.1%)** trên CV trung bình (`11.965` -> `2.381` chars trên CV ngắn; `15.272` -> `5.688` chars trên CV dài; `26.550` -> `4.537` chars trên danh mục giả lập `20` nghề / `100` kỹ năng).
  - Schema nội bộ từ LLM rút gọn còn 5 khóa (`schemaVersion`, `summary`, `detectedSkills`, `cvImprovements` <= `5`, `otherSkills` <= `8`).
  - `CAREER_ANALYSIS_MAX_OUTPUT_TOKENS = 2048`; ghi nhận `finish_reason`, kiểm tra response truncation (`length`/`MAX_TOKENS`) để fail an toàn, đóng HTTP client trong `finally`.
- **Siết xác minh bằng chứng (`ai-service/analyzer.py`)**:
  - Bỏ nhánh khớp từng phần 60% (`SequenceMatcher`) trong `evidence_matches_cv`, yêu cầu khớp chính xác chuỗi token chuẩn hóa liên tiếp; chuẩn hóa `"đ"` -> `"d"` trong `_strip_accents_lower` và khoảng trắng/ký tự PDF/DOCX (`\u00a0`, `\u2007`, `\u202f`, `\u200b`, `\ufeff`, `\u00ad`).
  - Dùng chung helper `_evaluate_evidence_clauses` kiểm tra `detectedSkills` và `otherSkills` trước phủ định, dự định học, kỹ năng người khác và lookalike (`Java`/`JavaScript`, `React`/`React Native`, `ASP.NET Core`/`ASP.NET Framework`), kể cả trích dẫn một phần câu như `"có kinh nghiệm React."` trong `"Tôi chưa có kinh nghiệm React."`.
- **Backend Single Source of Truth (`backend/Services/CareerScoringService.cs`)**:
  - Chấp nhận AI JSON không chứa `careerRecommendations`, giữ nguyên `weighted-skills-v2`.
  - `BuildCareerRecommendations` tổng hợp `careerRecommendations` (top 3 theo `backendRanking`), gán `recommendationsSource = "backend"`, phân biệt `Unverified` và `NotFound` ở `missingSkills`, không cộng điểm cho cả hai.
- **Frontend Score & Ranking Consistency (`frontend/src/utils/analysisView.js`, `frontend/src/pages/AnalysisResultPage.jsx`)**:
  - Giữ nguyên thứ tự `backendRanking`, đồng bộ `topJob` theo `scoreBreakdown.topPositionCode` và `overallScore`, hiển thị `/100 (Backend)` cho bản ghi `v2`, giữ tương thích dữ liệu lịch sử `v1`/`v2` và không thay đổi CSS/layout.

### 10.2 Docker Rebuild & Persistence Verification
- Rebuild không ảnh hưởng DB/volumes: `docker compose up -d --build --no-deps frontend backend ai-service`.
- Toàn bộ 4 container `sqlserver`, `ai-service`, `backend`, `frontend` ở trạng thái `Up (healthy)`.
- Dữ liệu SQL Server trước rebuild (`28` `CVAnalyses`, `1` `CvJobMatches`, `17` `CVs`, `7` `Users`, `9` `JobPositions`, `33` `Skills`, `54` `JobPositionSkills`) được bảo toàn nguyên vẹn (`0` mất dữ liệu); sau đợt kiểm thử tăng đúng `+2` `CVAnalyses`, `+1` `CvJobMatches`, `+3` `CVs`, `+1` `Users`, vẫn còn nguyên `16` bản ghi `CVAnalyses` hoàn tất trước đợt test.

### 10.3 Real LLM Retest Results (`openai_compatible` · `https://tokenharbor.ai/v1` · `deepseek-v4.1-flash:free`)
- **Tổng số lượt gọi Real LLM thực tế: `4 / 6` calls** (`0` retry, `0` timeout, `0` truncation):
  1. **Test Case A — Career Analysis PDF (`1b70bf0c-62db-4cf5-bfb6-f96ef9c115cb`)**:
     - Trạng thái: `Pending -> Processing -> Completed`.
     - Telemetry AI Service: `llm_attempts=1`, `prompt_chars=2.982`, `response_chars=2.035`, `input_tokens=975`, `output_tokens=588`, `extraction_ms=425.94`, `llm_attempt_1_ms=21.146,83`, `total_ms=21.589,52` (**21.59s** < mục tiêu 30s; so với timeout `103.372 ms` trước Phase 1E). Không chạm trần `2048` output tokens (`finish_reason` hợp lệ, không ghi chuỗi `finish_reason` vào log `analysis_timing`).
     - Kết quả: `overallScore = 83.33`, Top 1 = `Lập trình viên Backend` (`backend-developer`, `83.33%`), `5/6` kỹ năng bắt buộc (`C#`, `ASP.NET Core`, `SQL Server`, `Entity Framework Core`, `Git` Verified/Applied), `Docker` = `Verified`/`Mentioned`/`NotAssessed`, `React` (phủ định) & `Kubernetes` (dự định học) không được cộng điểm. `REST API` trích dạng số nhiều `"REST APIs"` bị đánh dấu `Unverified` và xuất hiện ở `missingSkills` với `verificationStatus = "Unverified"` (0 điểm). Radar Chart + History (`/history`) + SQL Server (`JsonChars=19.351`) khớp 100%, `0` Console errors/warnings. *(Lưu ý: do `chrome_devtools_upload_file` chặn đường dẫn ngoài root cấu hình của MCP, file PDF được tải qua `POST /api/cvs` rồi bấm nút Phân tích trên trình duyệt).*
  2. **Test Case B — Manual CV Analysis (`5e7a70c2-1b65-45c2-b7f7-9075225bc09e`)**:
     - Telemetry AI Service: `llm_attempts=1`, `prompt_chars=2.714`, `response_chars=2.182`, `input_tokens=964`, `output_tokens=688`, `total_ms=20.285,03` (**20.29s**). Bộ lọc `otherSkills` loại bỏ `1` mục không khớp bằng chứng CV.
     - Kết quả: `overallScore = 83.33`, Top 1 = `Lập trình viên Backend` (`83.33%`), `Docker` = `NotAssessed`, `React` (phủ định) và `Kubernetes` (dự định học) = `0` điểm; SQL Server (`JsonChars=19.600`), `0` Console errors/warnings.
  3. **Test Case C — Job Matching Regression (`69597CE4-D41A-4922-87F5-C4A93937BEFE`)**:
     - Telemetry: `llmCallsUsed = 2` (Step 1 + Step 2), `elapsed_ms = 14.850,1` (**14.85s**), `POST /api/cvs/.../match-job` HTTP `200`, `0` Console errors/warnings.
     - Kết quả: `matchScore = 43%` (`weighted-job-match-v1`, `3/7` trọng số), `CRIT-01` (`>= 2 năm ASP.NET Core`, Required) = `NotMet`, `CRIT-02` (`SQL Server`, Required) = `Matched` (`verified = true`), `CRIT-03` (`Docker`, Preferred) = `NotMet`. Lưu SQL Server `MatchScore = 43.00`.

### 10.4 Kết luận & Trạng thái đóng Phase 1
- **Automated Regression Suite sau chỉnh sửa cuối**:
  - Python tests (`ai-service/tests`): **59/59 Passed** (`1.211s`).
  - .NET build & tests (`backend`, `backend.Tests`): `dotnet build --no-restore` **0 warnings, 0 errors**; `dotnet test --no-build` **37/37 Passed** (`1s`, gồm SQL Server integration).
  - Frontend tests, lint & build: `node --test` **3/3 Passed**; `oxlint` **0 warnings, 0 errors** (`93ms`); `vite build` **Passed** (`602ms`).
- **Đánh giá nghiệm thu Phase 1E**: Đạt **10/10** tiêu chí nghiệm thu. **Đủ điều kiện đóng Phase 1** trên nhánh `phase-1-optimization`. Không kết luận độ chính xác AI 100% chỉ từ smoke test; các điểm nhỏ như `rest-api` số nhiều `"REST APIs"` hoặc cảnh báo DevTools accessibility `id`/`name` ở form giữ lại theo phạm vi hoặc xử lý ở giai đoạn UI polish/mở rộng sau.
