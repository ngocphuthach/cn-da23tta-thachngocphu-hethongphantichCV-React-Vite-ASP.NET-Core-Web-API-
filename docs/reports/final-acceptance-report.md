# Career Compass — Báo Cáo Nghiệm Thu Cuối

- Ngày: 01/12/2026
- Nhánh làm việc: `final/career-compass`
- Repository hiện tại: `D:\code CN`
- Không commit, push hoặc merge.

## Kết quả triển khai

### OCR, CV và Career Tools

- CV upload/manual/scan, OCR PDF local tiếng Việt/Anh, CV Quality, lịch sử Quality và Roadmap persistence đã được triển khai.
- Lịch sử Quality lưu trong `CvQualityAssessments`.
- Roadmap lưu trong `CareerRoadmaps`, đồng bộ theo tài khoản và mã nghề.
- Tải PDF thực tế đã có endpoint backend `GET /api/cv-analyses/{analysisId}/pdf` bằng QuestPDF Community; frontend có nút tải PDF và giữ tùy chọn in trang.
- Báo cáo PDF dùng A4, font DejaVu Sans hỗ trợ tiếng Việt, header/footer/pagination, kiểm tra quyền sở hữu, tên file an toàn và `Content-Type: application/pdf`.

### Alternative Skill Groups

- Đã thêm entity `AlternativeSkillGroup`, `AlternativeSkillGroupMember` và migration additive `20261201150029_AlternativeSkillGroups`.
- Migration đã restore-test trên database cô lập, sau đó áp dụng vào database chính.
- Database chính: 3 nhóm thay thế, 7 thành viên, CatalogRevision 5.
- Scoring triển khai algorithm `weighted-skills-v3`; kết quả `weighted-skills-v2` lịch sử vẫn được đọc và không tính lại.
- Trong một nhóm OR, nhiều kỹ năng chỉ tính một lần và chỉ điểm cho evidence đã xác minh.
- Admin có API CRUD/list và UI thêm/gỡ thành viên nhóm thay thế.

### DataProtection

- Backend cấu hình `PersistKeysToFileSystem`, application name `CareerCompass` và thư mục `/app/dataprotection-keys`.
- Docker Compose lưu key bằng volume `cvadvisor-dataprotection-keys`.
- Backend được rebuild và restart; key XML vẫn còn tại `/app/dataprotection-keys` và container duy trì `/health=200`, không tạo key mới khi restart.

### Giao diện

- Giao diện CV đã có bố cục hai cột desktop, một cột mobile, preview PDF, stepper, drag/drop, thao tác thay/xóa file và trạng thái Backend thực.
- Polling phân tích có cleanup timer/AbortController và retry rõ ràng.
- Admin Catalog bổ sung tab quản lý nhóm kỹ năng thay thế.
- Hạn chế còn lại: browser E2E authenticated cần tài khoản test được cấp riêng; không dùng tài khoản/người dùng thật.

## Database

- Backup trước thay đổi: `CvAdvisorDb_pre_final_20261201_1010.bak`, đã qua `RESTORE VERIFYONLY`.
- Migration OR đã áp dụng trên database cô lập trước database chính.
- Database chính giữ volumes SQL Server và CV files.
- Catalog chính đang ở Revision 5 sau migration OR.
- Không reset database, không xóa volume và không thay đổi dữ liệu người dùng/CV lịch sử.

## Kiểm thử

| Thành phần | Kết quả |
|---|---|
| Python AI Service | 76/76 pass |
| Backend build | Pass, 0 warning, 0 error |
| Backend tests | 45/45 pass |
| Frontend unit tests | 10/10 pass |
| Frontend lint | Pass |
| Frontend production build | Pass |
| Docker Compose config | Pass |
| Docker containers | backend, frontend, ai-service, sqlserver healthy |
| `/health` và `/ready` | 200 |
| CORS login preflight | 204, Origin được phép |
| PDF generator unit test | Pass; output bắt đầu `%PDF` |
| DataProtection key restart | Key tồn tại sau restart backend |
| Migration cô lập | 3 nhóm, 7 thành viên, migration history thành công |
| E2E isolated API/User/Admin | Pass cho register/login/access ownership/Quality/Roadmap/PDF |
| OCR real in AI container | Pass; synthetic scanned PDF trích xuất text |
| Browser CV/Admin | Pass login/admin smoke; 390px `/cvs` không tràn |

## Scientific evaluation offline

- Đã chạy `ai-service/scripts/evaluate.py` trên 50 trường hợp synthetic.
- Keyword baseline: TP 69, FP 79, FN 0, Precision 46.62%, Recall 100%, F1 63.59%, Exact Match 20%.
- Dataset được ghi rõ là synthetic, không đại diện CV thật.
- LLM-only và Hybrid chưa chạy do chưa có phê duyệt Real LLM; không tạo kết quả giả.

## Trạng thái chức năng

| Chức năng | Trạng thái |
|---|---|
| OCR PDF scan | Implemented, offline/OCR unit và runtime đã kiểm tra |
| CV Quality persistence/history | Implemented |
| Roadmap database persistence | Implemented |
| CV comparison | Implemented, chưa đầy đủ authenticated browser E2E |
| OR skill groups | Implemented, migration và regression tests |
| Direct PDF download | Implemented |
| DataProtection persistence | Implemented |
| User/Admin browser E2E | Chưa xác minh bằng credential thật/test account chưa được cung cấp |
| Real LLM acceptance | Chưa chạy; không tiêu ngân sách/provider |

## Cấu trúc tài liệu

Tài liệu Markdown cũ về diagnostic, upgrade và validation được gộp vào báo cáo này. Dataset catalog/evaluation và báo cáo Word đồ án được giữ lại. Chỉ README root được giữ ở cấp repository.

## Nghiệm thu cô lập

- Đã tạo database `CvAdvisorDb_E2E` riêng bằng restore backup, áp dụng các migration Career Tools và OR; môi trường test đã được xóa sau kiểm thử.
- Đã seed tài khoản User/Admin tổng hợp trong database cô lập; không tạo hoặc reset account trong database chính.
- Backend test chạy trên port cô lập `5100`, frontend test trên port cô lập `5174`, fake AI local không gọi provider ngoài.
- User A/User B/Admin đã đăng nhập thành công. Sai mật khẩu trả `401`; User gọi Admin API trả `403`.
- User B truy cập CV và báo cáo Quality/analysis của User A không được phép.
- Đã upload synthetic PDF text, DOCX và scanned PDF; scanned PDF được OCR thực trong AI container và trích xuất nội dung.
- CV Quality lưu `1` assessment và Roadmap lưu `2` kỹ năng, đọc lại sau lưu.
- PDF endpoint trả `200 application/pdf`, `Content-Disposition` đúng; không auth `401`, User B `404`.
- PyMuPDF đọc được PDF thực tế gồm header, score, ranking, skills và gợi ý; PDF output là 1 trang trong fixture hiện tại.
- Admin Dashboard, Users, Catalog jobs/skills và Alternative Groups trả dữ liệu hợp lệ. Route `/admin/catalog?tab=alternatives` ở mobile không tràn.
- Trang `/cvs` đã kiểm tra ở viewport `390px`, `documentWidth=375px`, `scrollWidth=375px`, không tràn ngang lúc chưa chọn file.
- Các screenshot minh chứng tổng hợp được lưu ngoài repository trong thư mục session; không chứa dữ liệu cá nhân.

## Sửa lỗi tìm thấy trong nghiệm thu

- Thêm containment ngang cho layout CV, tab, CV cards và preview PDF ở mobile.
- Thêm DataProtection persistent volume/key path đã triển khai trước đó.

## Blockers thực sự

1. Real LLM chưa được chạy vì chưa có phê duyệt ngân sách/provider riêng.
2. PDF fixture hiện tại là 1 trang; render đa trang vẫn cần dữ liệu phân tích thực hoặc fixture nhiều trang trong session riêng.
3. DataProtection đã xác minh volume, file key và persistence sau restart; payload bảo vệ trước restart và giải mã sau restart chưa được chạy bằng process/host test riêng.
