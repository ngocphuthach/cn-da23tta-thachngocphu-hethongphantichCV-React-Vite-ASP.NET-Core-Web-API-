-- Career Compass Phase 2. SQL Server. Run preview first; default always rolls back.
-- Use a backed-up target database selected explicitly in SSMS. No USE statement.
SET NOCOUNT ON;
SET XACT_ABORT ON;
DECLARE @Apply bit = 0; -- CHANGE TO 1 ONLY AFTER REVIEWING PREVIEW AND BACKUP
DECLARE @Skills table(Code varchar(60) PRIMARY KEY, Name nvarchar(100), Category nvarchar(60));
DECLARE @Jobs table(Code varchar(50) PRIMARY KEY, Name nvarchar(120), Category nvarchar(60), Description nvarchar(1000));
DECLARE @Links table(JobCode varchar(50), SkillCode varchar(60), Importance tinyint, IsRequired bit, PRIMARY KEY(JobCode,SkillCode));
INSERT @Skills VALUES
(N'android-sdk',N'Android SDK',N'Mobile'),
(N'jetpack',N'Android Jetpack',N'Mobile'),
(N'jetpack-compose',N'Jetpack Compose',N'Mobile'),
(N'room',N'Room',N'Mobile'),
(N'coroutines',N'Kotlin Coroutines',N'Mobile'),
(N'gradle',N'Gradle',N'Mobile'),
(N'firebase',N'Firebase',N'Mobile'),
(N'android-testing',N'Android Testing',N'Mobile'),
(N'ios-sdk',N'iOS SDK',N'Mobile'),
(N'xcode',N'Xcode',N'Mobile'),
(N'swiftui',N'SwiftUI',N'Mobile'),
(N'uikit',N'UIKit',N'Mobile'),
(N'core-data',N'Core Data',N'Mobile'),
(N'xctest',N'XCTest',N'Mobile'),
(N'combine',N'Combine',N'Mobile'),
(N'testflight',N'TestFlight',N'Mobile'),
(N'mobile-ui',N'Mobile UI',N'Mobile'),
(N'mobile-debugging',N'Mobile Debugging',N'Mobile'),
(N'flutter',N'Flutter',N'Mobile'),
(N'dart',N'Dart',N'Mobile'),
(N'react-native',N'React Native',N'Mobile'),
(N'mobile-testing',N'Mobile Testing',N'Mobile'),
(N'numpy',N'NumPy',N'Data'),
(N'jupyter',N'Jupyter',N'Data'),
(N'matplotlib',N'Matplotlib',N'Data'),
(N'experiment-design',N'Experimental Design',N'Data'),
(N'model-evaluation',N'Model Evaluation',N'Data'),
(N'pytorch',N'PyTorch',N'Data'),
(N'tensorflow',N'TensorFlow',N'Data'),
(N'bug-reporting',N'Bug Reporting',N'Quality Assurance'),
(N'regression-testing',N'Regression Testing',N'Quality Assurance'),
(N'jira',N'Jira',N'Quality Assurance'),
(N'postman',N'Postman',N'Quality Assurance'),
(N'exploratory-testing',N'Exploratory Testing',N'Quality Assurance'),
(N'test-management',N'Test Management',N'Quality Assurance'),
(N'automation-testing',N'Test Automation',N'Quality Assurance'),
(N'playwright',N'Playwright',N'Quality Assurance'),
(N'cypress',N'Cypress',N'Quality Assurance'),
(N'pytest',N'pytest',N'Quality Assurance'),
(N'junit',N'JUnit',N'Quality Assurance'),
(N'xunit',N'xUnit',N'Quality Assurance'),
(N'networking',N'Computer Networking',N'Infrastructure'),
(N'iam',N'Identity and Access Management',N'Infrastructure'),
(N'infrastructure-as-code',N'Infrastructure as Code',N'Infrastructure'),
(N'aws',N'AWS',N'Infrastructure'),
(N'azure',N'Azure',N'Infrastructure'),
(N'gcp',N'Google Cloud',N'Infrastructure'),
(N'terraform',N'Terraform',N'Infrastructure'),
(N'kubernetes',N'Kubernetes',N'Infrastructure'),
(N'cloud-monitoring',N'Cloud Monitoring',N'Infrastructure'),
(N'system-administration',N'System Administration',N'Infrastructure'),
(N'backup-recovery',N'Backup and Recovery',N'Infrastructure'),
(N'windows-server',N'Windows Server',N'Infrastructure'),
(N'active-directory',N'Active Directory',N'Infrastructure'),
(N'powershell',N'PowerShell',N'Infrastructure'),
(N'bash',N'Bash',N'Infrastructure'),
(N'virtualization',N'Virtualization',N'Infrastructure'),
(N'dns',N'DNS',N'Infrastructure'),
(N'network-security',N'Network Security',N'Security'),
(N'incident-response',N'Incident Response',N'Security'),
(N'vulnerability-assessment',N'Vulnerability Assessment',N'Security'),
(N'siem',N'SIEM',N'Security'),
(N'owasp',N'OWASP',N'Security'),
(N'wireshark',N'Wireshark',N'Security'),
(N'threat-analysis',N'Threat Analysis',N'Security'),
(N'security-logging',N'Security Logging',N'Security'),
(N'requirements-analysis',N'Requirements Analysis',N'Business'),
(N'process-modeling',N'Process Modeling',N'Business'),
(N'stakeholder-communication',N'Stakeholder Communication',N'Business'),
(N'user-stories',N'User Stories',N'Business'),
(N'uml',N'UML',N'Business'),
(N'bpmn',N'BPMN',N'Business'),
(N'acceptance-criteria',N'Acceptance Criteria',N'Business'),
(N'agile',N'Agile',N'Business'),
(N'user-research',N'User Research',N'Design'),
(N'wireframing',N'Wireframing',N'Design'),
(N'prototyping',N'Prototyping',N'Design'),
(N'usability-testing',N'Usability Testing',N'Design'),
(N'visual-design',N'Visual Design',N'Design'),
(N'figma',N'Figma',N'Design'),
(N'design-systems',N'Design Systems',N'Design'),
(N'accessibility',N'Accessibility',N'Design'),
(N'information-architecture',N'Information Architecture',N'Design'),
(N'responsive-design',N'Responsive Design',N'Design'),
(N'interaction-design',N'Interaction Design',N'Design');
INSERT @Jobs VALUES
(N'android-developer',N'Lập trình viên Android',N'Mobile',N'Xây dựng ứng dụng Android native với Kotlin.'),
(N'ios-developer',N'Lập trình viên iOS',N'Mobile',N'Phát triển ứng dụng native trên hệ sinh thái Apple.'),
(N'cross-platform-developer',N'Lập trình viên đa nền tảng',N'Mobile',N'Phát triển ứng dụng di động dùng chung codebase.'),
(N'data-scientist',N'Nhà khoa học dữ liệu',N'Data',N'Xây dựng và đánh giá mô hình phân tích dự báo.'),
(N'manual-tester',N'Kiểm thử viên thủ công',N'Quality Assurance',N'Thiết kế ca kiểm thử và báo cáo lỗi phần mềm.'),
(N'automation-tester',N'Kỹ sư kiểm thử tự động',N'Quality Assurance',N'Xây dựng bộ kiểm thử tự động và tích hợp CI.'),
(N'cloud-engineer',N'Kỹ sư Cloud',N'Infrastructure',N'Thiết kế và vận hành hạ tầng đám mây.'),
(N'system-administrator',N'Quản trị hệ thống',N'Infrastructure',N'Quản lý máy chủ, mạng, sao lưu và vận hành.'),
(N'cybersecurity-analyst',N'Chuyên viên an ninh mạng',N'Security',N'Phân tích rủi ro và giám sát sự kiện bảo mật.'),
(N'business-analyst',N'Chuyên viên phân tích nghiệp vụ',N'Business',N'Thu thập yêu cầu và mô hình hóa quy trình nghiệp vụ.'),
(N'ui-ux-designer',N'Thiết kế UI/UX',N'Design',N'Nghiên cứu người dùng và thiết kế giao diện sản phẩm.');
INSERT @Links VALUES
(N'android-developer',N'kotlin',5,1),
(N'android-developer',N'android-sdk',5,1),
(N'android-developer',N'jetpack',4,1),
(N'android-developer',N'rest-api',4,1),
(N'android-developer',N'git',4,1),
(N'android-developer',N'jetpack-compose',3,0),
(N'android-developer',N'room',3,0),
(N'android-developer',N'coroutines',3,0),
(N'android-developer',N'gradle',2,0),
(N'android-developer',N'firebase',2,0),
(N'android-developer',N'android-testing',2,0),
(N'ios-developer',N'swift',5,1),
(N'ios-developer',N'ios-sdk',5,1),
(N'ios-developer',N'xcode',4,1),
(N'ios-developer',N'rest-api',4,1),
(N'ios-developer',N'git',4,1),
(N'ios-developer',N'swiftui',3,0),
(N'ios-developer',N'uikit',3,0),
(N'ios-developer',N'core-data',3,0),
(N'ios-developer',N'xctest',2,0),
(N'ios-developer',N'combine',2,0),
(N'ios-developer',N'testflight',2,0),
(N'cross-platform-developer',N'mobile-ui',5,1),
(N'cross-platform-developer',N'rest-api',5,1),
(N'cross-platform-developer',N'git',4,1),
(N'cross-platform-developer',N'mobile-debugging',4,1),
(N'cross-platform-developer',N'flutter',3,0),
(N'cross-platform-developer',N'dart',3,0),
(N'cross-platform-developer',N'react-native',3,0),
(N'cross-platform-developer',N'typescript',2,0),
(N'cross-platform-developer',N'dotnet-maui',2,0),
(N'cross-platform-developer',N'firebase',2,0),
(N'cross-platform-developer',N'mobile-testing',2,0),
(N'data-scientist',N'python',5,1),
(N'data-scientist',N'statistics',5,1),
(N'data-scientist',N'machine-learning',4,1),
(N'data-scientist',N'pandas',4,1),
(N'data-scientist',N'scikit-learn',4,1),
(N'data-scientist',N'numpy',3,0),
(N'data-scientist',N'jupyter',3,0),
(N'data-scientist',N'matplotlib',3,0),
(N'data-scientist',N'experiment-design',2,0),
(N'data-scientist',N'model-evaluation',2,0),
(N'data-scientist',N'pytorch',2,0),
(N'data-scientist',N'tensorflow',2,0),
(N'data-scientist',N'sql',2,0),
(N'manual-tester',N'manual-testing',5,1),
(N'manual-tester',N'test-design',5,1),
(N'manual-tester',N'bug-reporting',4,1),
(N'manual-tester',N'regression-testing',4,1),
(N'manual-tester',N'jira',3,0),
(N'manual-tester',N'postman',3,0),
(N'manual-tester',N'api-testing',3,0),
(N'manual-tester',N'sql',2,0),
(N'manual-tester',N'exploratory-testing',2,0),
(N'manual-tester',N'test-management',2,0),
(N'automation-tester',N'test-design',5,1),
(N'automation-tester',N'automation-testing',5,1),
(N'automation-tester',N'api-testing',4,1),
(N'automation-tester',N'git',4,1),
(N'automation-tester',N'ci-cd',4,1),
(N'automation-tester',N'selenium',3,0),
(N'automation-tester',N'playwright',3,0),
(N'automation-tester',N'cypress',3,0),
(N'automation-tester',N'pytest',2,0),
(N'automation-tester',N'junit',2,0),
(N'automation-tester',N'xunit',2,0),
(N'automation-tester',N'javascript',2,0),
(N'automation-tester',N'python',2,0),
(N'cloud-engineer',N'cloud',5,1),
(N'cloud-engineer',N'networking',5,1),
(N'cloud-engineer',N'linux',4,1),
(N'cloud-engineer',N'iam',4,1),
(N'cloud-engineer',N'infrastructure-as-code',4,1),
(N'cloud-engineer',N'aws',3,0),
(N'cloud-engineer',N'azure',3,0),
(N'cloud-engineer',N'gcp',3,0),
(N'cloud-engineer',N'terraform',2,0),
(N'cloud-engineer',N'kubernetes',2,0),
(N'cloud-engineer',N'docker',2,0),
(N'cloud-engineer',N'cloud-monitoring',2,0),
(N'system-administrator',N'networking',5,1),
(N'system-administrator',N'system-administration',5,1),
(N'system-administrator',N'backup-recovery',4,1),
(N'system-administrator',N'monitoring',4,1),
(N'system-administrator',N'linux',3,0),
(N'system-administrator',N'windows-server',3,0),
(N'system-administrator',N'active-directory',3,0),
(N'system-administrator',N'powershell',2,0),
(N'system-administrator',N'bash',2,0),
(N'system-administrator',N'virtualization',2,0),
(N'system-administrator',N'dns',2,0),
(N'cybersecurity-analyst',N'networking',5,1),
(N'cybersecurity-analyst',N'network-security',5,1),
(N'cybersecurity-analyst',N'incident-response',4,1),
(N'cybersecurity-analyst',N'vulnerability-assessment',4,1),
(N'cybersecurity-analyst',N'siem',3,0),
(N'cybersecurity-analyst',N'owasp',3,0),
(N'cybersecurity-analyst',N'wireshark',3,0),
(N'cybersecurity-analyst',N'linux',2,0),
(N'cybersecurity-analyst',N'iam',2,0),
(N'cybersecurity-analyst',N'threat-analysis',2,0),
(N'cybersecurity-analyst',N'security-logging',2,0),
(N'business-analyst',N'requirements-analysis',5,1),
(N'business-analyst',N'process-modeling',5,1),
(N'business-analyst',N'stakeholder-communication',4,1),
(N'business-analyst',N'user-stories',4,1),
(N'business-analyst',N'uml',3,0),
(N'business-analyst',N'bpmn',3,0),
(N'business-analyst',N'jira',3,0),
(N'business-analyst',N'sql',2,0),
(N'business-analyst',N'acceptance-criteria',2,0),
(N'business-analyst',N'agile',2,0),
(N'ui-ux-designer',N'user-research',5,1),
(N'ui-ux-designer',N'wireframing',5,1),
(N'ui-ux-designer',N'prototyping',4,1),
(N'ui-ux-designer',N'usability-testing',4,1),
(N'ui-ux-designer',N'visual-design',4,1),
(N'ui-ux-designer',N'figma',3,0),
(N'ui-ux-designer',N'design-systems',3,0),
(N'ui-ux-designer',N'accessibility',3,0),
(N'ui-ux-designer',N'information-architecture',2,0),
(N'ui-ux-designer',N'responsive-design',2,0),
(N'ui-ux-designer',N'interaction-design',2,0);
IF @@TRANCOUNT <> 0 THROW 51000, 'Run in a new session without an open transaction.', 1;
IF OBJECT_ID('dbo.CatalogRevisions') IS NULL OR OBJECT_ID('dbo.JobPositionSkills') IS NULL THROW 51001, 'Not a compatible Career Compass database.', 1;
SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;
BEGIN TRY
 BEGIN TRANSACTION;
 DECLARE @revision bigint;
 SELECT @revision=Version FROM dbo.CatalogRevisions WITH (UPDLOCK,HOLDLOCK) WHERE RevisionId=1;
 IF @revision IS NULL THROW 51002, 'Missing catalog revision.', 1;
 SELECT DB_NAME() AS TargetDatabase, @Apply AS ApplyMode, @revision AS CurrentRevision;
 SELECT s.Code,s.Name, CASE WHEN t.SkillId IS NULL THEN 'Added' WHEN t.IsActive=0 OR t.Name<>s.Name THEN 'Conflict' ELSE 'Existing' END AS Status
 FROM @Skills s LEFT JOIN dbo.Skills t ON t.Code=s.Code ORDER BY s.Code;
 SELECT j.Code,j.Name,CASE WHEN t.JobPositionId IS NULL THEN 'Added' ELSE 'Existing (preserved)' END AS Status
 FROM @Jobs j LEFT JOIN dbo.JobPositions t ON t.Code=j.Code ORDER BY j.Code;
 IF EXISTS(SELECT 1 FROM @Skills s JOIN dbo.Skills t ON t.Code=s.Code WHERE t.IsActive=0 OR t.Name<>s.Name)
    THROW 51003, 'Skill code conflict; resolve manually, no changes applied.', 1;
 IF EXISTS(SELECT 1 FROM @Skills s JOIN dbo.Skills t ON t.Name=s.Name AND t.Code<>s.Code)
    THROW 51004, 'Duplicate skill name with different code; resolve manually.', 1;
 IF EXISTS(SELECT 1 FROM @Jobs j JOIN dbo.JobPositions t ON t.Name=j.Name AND t.Code<>j.Code)
    THROW 51005, 'Duplicate job name with different code; resolve manually.', 1;
 -- Preview is strictly read-only: never consume identity values or update data.
 IF @Apply=0
 BEGIN
   SELECT COUNT(*) AS SkillsToAdd FROM @Skills s WHERE NOT EXISTS(SELECT 1 FROM dbo.Skills t WHERE t.Code=s.Code)
     AND EXISTS(SELECT 1 FROM @Links l WHERE l.SkillCode=s.Code AND NOT EXISTS(SELECT 1 FROM dbo.JobPositions j WHERE j.Code=l.JobCode));
   SELECT COUNT(*) AS JobsToAdd FROM @Jobs j WHERE NOT EXISTS(SELECT 1 FROM dbo.JobPositions t WHERE t.Code=j.Code);
   SELECT COUNT(*) AS LinksToAdd FROM @Links l WHERE NOT EXISTS(SELECT 1 FROM dbo.JobPositions j WHERE j.Code=l.JobCode);
   SELECT l.* FROM @Links l WHERE NOT EXISTS(SELECT 1 FROM dbo.JobPositions j WHERE j.Code=l.JobCode) ORDER BY l.JobCode,l.IsRequired DESC,l.Importance DESC;
   ROLLBACK TRANSACTION;
   RETURN;
 END;
 DECLARE @InsertedJobs table(JobPositionId int PRIMARY KEY, Code varchar(50));
 DECLARE @skillCount int, @jobCount int, @linkCount int;
 INSERT dbo.Skills(Code,Name,Category,IsActive)
 SELECT s.Code,s.Name,s.Category,1 FROM @Skills s WHERE NOT EXISTS(SELECT 1 FROM dbo.Skills t WHERE t.Code=s.Code)
 AND EXISTS(SELECT 1 FROM @Links l WHERE l.SkillCode=s.Code AND NOT EXISTS(SELECT 1 FROM dbo.JobPositions j WHERE j.Code=l.JobCode));
 SET @skillCount=@@ROWCOUNT;
 INSERT dbo.JobPositions(Code,Name,Category,Description,IsActive)
 OUTPUT inserted.JobPositionId, inserted.Code INTO @InsertedJobs
 SELECT j.Code,j.Name,j.Category,j.Description,1 FROM @Jobs j WHERE NOT EXISTS(SELECT 1 FROM dbo.JobPositions t WHERE t.Code=j.Code);
 SET @jobCount=@@ROWCOUNT;
 IF EXISTS(SELECT 1 FROM @Links l JOIN @InsertedJobs j ON j.Code=l.JobCode LEFT JOIN dbo.Skills s ON s.Code=l.SkillCode AND s.IsActive=1 WHERE s.SkillId IS NULL)
    THROW 51006, 'Missing/inactive linked skill; no changes applied.', 1;
 -- Never alter existing jobs or their links, including administrator customizations.
 INSERT dbo.JobPositionSkills(JobPositionId,SkillId,Importance,IsRequired)
 SELECT j.JobPositionId,s.SkillId,l.Importance,l.IsRequired FROM @Links l JOIN @InsertedJobs j ON j.Code=l.JobCode JOIN dbo.Skills s ON s.Code=l.SkillCode;
 SET @linkCount=@@ROWCOUNT;
 IF @skillCount+@jobCount+@linkCount>0 UPDATE dbo.CatalogRevisions SET Version=Version+1 WHERE RevisionId=1;
 SELECT @skillCount AS SkillsAdded,@jobCount AS JobsAdded,@linkCount AS LinksAdded,(SELECT Version FROM dbo.CatalogRevisions WHERE RevisionId=1) AS ResultRevision;
 IF @Apply=1 COMMIT TRANSACTION; ELSE ROLLBACK TRANSACTION;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK TRANSACTION;
 THROW;
END CATCH;
