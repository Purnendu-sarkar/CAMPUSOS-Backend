$ErrorActionPreference = "Stop"
$container = "campusos-auth-rehearsal-20261220"
$port = 55432
$databasePassword = [guid]::NewGuid().ToString("N")
$backendProcess = $null
$frontendProcess = $null
$backendLog = [IO.Path]::GetTempFileName()
$backendErrorLog = [IO.Path]::GetTempFileName()
$frontendLog = [IO.Path]::GetTempFileName()
$frontendErrorLog = [IO.Path]::GetTempFileName()

function Invoke-DbSql([string]$sql, [switch]$Scalar) {
	$output = $sql | docker exec -i $container psql -U postgres -d campusos -v ON_ERROR_STOP=1 -tA
	if ($LASTEXITCODE -ne 0) { throw "PostgreSQL command failed." }
	if ($Scalar) { return ($output | Select-Object -Last 1).ToString().Trim() }
	return $output
}

function Assert-Equal([string]$actual, [string]$expected, [string]$label) {
	if ($actual.Trim() -ne $expected) { throw "$label failed: expected [$expected], got [$actual]" }
	Write-Host "PASS $label"
}

$oldMigration = Join-Path $PSScriptRoot "..\prisma\migrations\20261127045424_init_campusos_auth\migration.sql"
$newMigration = Join-Path $PSScriptRoot "..\prisma\migrations\20261220000000_production_auth\migration.sql"
$preflight = Join-Path $PSScriptRoot "auth-migration-preflight.sql"

$existing = docker ps -aq --filter "name=^$container$"
if ($existing) { docker rm -f $container | Out-Null }
Start-Sleep -Seconds 2
docker run -d --name $container -e "POSTGRES_PASSWORD=$databasePassword" -e "POSTGRES_DB=campusos" -p "${port}:5432" postgres:16 | Out-Null
try {
	$ready = $false
	$consecutiveReady = 0
	for ($attempt = 0; $attempt -lt 45; $attempt++) {
		docker exec $container pg_isready -U postgres -d campusos *> $null
		if ($LASTEXITCODE -eq 0) { $consecutiveReady++ } else { $consecutiveReady = 0 }
		if ($consecutiveReady -ge 2) { $ready = $true; break }
		Start-Sleep -Seconds 1
	}
	if (-not $ready) { throw "Disposable PostgreSQL did not become ready." }
	Start-Sleep -Seconds 2

	Get-Content -Raw $oldMigration | docker exec -i $container psql -U postgres -d campusos -v ON_ERROR_STOP=1 | Out-Null
	$fixturePassword = "RehearsalPassword-Only-123"
	$hash = (node -e "const b=require('bcryptjs'); b.hash(process.argv[1],12).then(console.log)" $fixturePassword).Trim()
	$fixture = @"
INSERT INTO users (id,name,email,password,role,status,"authProvider","isVerified","needPasswordChange","isDeleted","createdAt","updatedAt") VALUES
('u-student','Student','Student@Example.edu','$hash','STUDENT','ACTIVE','CREDENTIALS',true,false,false,NOW(),NOW()),
('u-teacher','Teacher','Teacher@Example.edu','$hash','TEACHER','PENDING_APPROVAL','CREDENTIALS',false,false,false,NOW(),NOW()),
('u-alumni','Alumni','Alumni@Example.edu','$hash','ALUMNI','SUSPENDED','CREDENTIALS',true,false,false,NOW(),NOW()),
('u-club-student','Club Student','Club.Student@Example.edu','$hash','CLUB_ADMIN','ACTIVE','CREDENTIALS',true,false,false,NOW(),NOW()),
('u-club-teacher','Club Teacher','Club.Teacher@Example.edu','$hash','CLUB_ADMIN','ACTIVE','CREDENTIALS',true,false,false,NOW(),NOW()),
('u-club-none','Club Unmapped','Club.None@Example.edu','$hash','CLUB_ADMIN','ACTIVE','CREDENTIALS',false,false,false,NOW(),NOW()),
('u-moderator','Moderator','Moderator@Example.edu','$hash','MODERATOR','BLOCKED','CREDENTIALS',false,false,false,NOW(),NOW()),
('u-university-admin','University Admin','University.Admin@Example.edu','$hash','UNIVERSITY_ADMIN','ACTIVE','CREDENTIALS',true,false,false,NOW(),NOW()),
('u-google','Google User','Google@Example.edu',NULL,'STUDENT','ACTIVE','GOOGLE',true,false,false,NOW(),NOW());
INSERT INTO student_profiles (id,"userId","studentId",department,batch,skills,"createdAt","updatedAt") VALUES ('sp-club','u-club-student','S-CLUB','CSE','2024',ARRAY[]::text[],NOW(),NOW());
INSERT INTO teacher_profiles (id,"userId","employeeId",department,designation,specialization,"createdAt","updatedAt") VALUES ('tp-club','u-club-teacher','T-CLUB','CSE','Lecturer',ARRAY[]::text[],NOW(),NOW());
"@
	Invoke-DbSql $fixture | Out-Null
	Write-Host "--- read-only preflight ---"
	Get-Content -Raw $preflight | docker exec -i $container psql -U postgres -d campusos -v ON_ERROR_STOP=1
	Get-Content -Raw $newMigration | docker exec -i $container psql -U postgres -d campusos -v ON_ERROR_STOP=1 | Out-Null

	Assert-Equal (Invoke-DbSql 'SELECT count(*) FROM users;' -Scalar) '9' 'user count preserved'
	Assert-Equal (Invoke-DbSql 'SELECT count(*) FROM student_profiles;' -Scalar) '1' 'student profile count preserved'
	Assert-Equal (Invoke-DbSql 'SELECT count(*) FROM teacher_profiles;' -Scalar) '1' 'teacher profile count preserved'
	Assert-Equal (Invoke-DbSql 'SELECT count(*) FROM user_roles;' -Scalar) '9' 'one role assignment per fixture user'
	Assert-Equal (Invoke-DbSql 'SELECT role::text FROM user_roles WHERE "userId" = ''u-university-admin'';' -Scalar) 'ADMIN' 'UNIVERSITY_ADMIN maps to ADMIN'
	Assert-Equal (Invoke-DbSql 'SELECT role::text FROM user_roles WHERE "userId" = ''u-club-student'';' -Scalar) 'STUDENT' 'CLUB_ADMIN student profile maps to STUDENT'
	Assert-Equal (Invoke-DbSql 'SELECT role::text FROM user_roles WHERE "userId" = ''u-club-teacher'';' -Scalar) 'TEACHER' 'CLUB_ADMIN teacher profile maps to TEACHER'
	Assert-Equal (Invoke-DbSql 'SELECT role::text FROM user_roles WHERE "userId" = ''u-club-none'';' -Scalar) 'STUDENT' 'CLUB_ADMIN without profile maps to STUDENT'
	Assert-Equal (Invoke-DbSql 'SELECT status::text FROM users WHERE id = ''u-moderator'';' -Scalar) 'SUSPENDED' 'BLOCKED maps to SUSPENDED'
	Assert-Equal (Invoke-DbSql 'SELECT count(*) FROM users WHERE email = lower(email);' -Scalar) '9' 'emails normalized to lowercase'
	Assert-Equal (Invoke-DbSql 'SELECT count(*) FROM audit_logs WHERE action = ''LEGACY_CLUB_ADMIN_REQUIRES_CLUB_ASSIGNMENT'';' -Scalar) '3' 'legacy club assignment records created'
	Write-Host "PASS password hashes remain populated: $((Invoke-DbSql 'SELECT count(*) FROM users WHERE "passwordHash" IS NOT NULL;' -Scalar))"
	$env:DATABASE_URL = "postgresql://postgres:$databasePassword@127.0.0.1:$port/campusos"
	$env:EMAIL_SENDER = "rehearsal@example.invalid"
	$env:SUPER_ADMIN_NAME = "Rehearsal Admin"
	$env:SUPER_ADMIN_EMAIL = "rehearsal-admin@example.invalid"
	$env:SUPER_ADMIN_PASSWORD = "RehearsalPassword-Only-Local-123"
	$env:NODE_ENV = "test"
	npm run db:seed | Out-Null
	if ($LASTEXITCODE -ne 0) { throw "First disposable seed failed." }
	$seedHashBefore = Invoke-DbSql 'SELECT "passwordHash" FROM users WHERE email = ''rehearsal-admin@example.invalid'';' -Scalar
	npm run db:seed | Out-Null
	if ($LASTEXITCODE -ne 0) { throw "Second disposable seed failed." }
	$seedHashAfter = Invoke-DbSql 'SELECT "passwordHash" FROM users WHERE email = ''rehearsal-admin@example.invalid'';' -Scalar
	if ($seedHashBefore -ne $seedHashAfter) { throw "Seed reset an existing admin password." }
	Assert-Equal (Invoke-DbSql 'SELECT count(*) FROM user_roles WHERE "userId" = (SELECT id FROM users WHERE email = ''rehearsal-admin@example.invalid'');' -Scalar) '1' 'seed role idempotence'
	Write-Host "PASS seed idempotence and password preservation"
	$env:TEST_DATABASE_URL = $env:DATABASE_URL
	npm test | Out-Null
	if ($LASTEXITCODE -ne 0) { throw "Disposable API integration suite failed." }
	Write-Host "PASS disposable API integration suite"
	$env:PORT = "5000"
	$env:SMTP_USER = ""
	$env:SMTP_PASSWORD = ""
	$env:EMAIL_SENDER = "rehearsal@example.invalid"
	$env:CLOUDINARY_CLOUD_NAME = ""
	$env:CLOUDINARY_API_KEY = ""
	$env:CLOUDINARY_API_SECRET = ""
	$backendProcess = Start-Process -FilePath "npm.cmd" -ArgumentList @("run", "start") -WorkingDirectory (Join-Path $PSScriptRoot "..") -RedirectStandardOutput $backendLog -RedirectStandardError $backendErrorLog -PassThru -WindowStyle Hidden
	$backendReady = $false
	for ($attempt = 0; $attempt -lt 30; $attempt++) {
		try { Invoke-RestMethod -Uri "http://localhost:5000/" -TimeoutSec 2 | Out-Null; $backendReady = $true; break } catch { Start-Sleep -Seconds 1 }
	}
	if (-not $backendReady) { throw "Backend did not start against the disposable database." }
	Write-Host "PASS backend startup smoke"
	$frontendPath = Join-Path $PSScriptRoot "..\..\CAMPUSOS-Frontend"
	$env:BACKEND_API_URL = "http://localhost:5000"
	Push-Location $frontendPath
	try { npm.cmd run build | Out-Null; if ($LASTEXITCODE -ne 0) { throw "Frontend build failed for rewrite smoke." } } finally { Pop-Location }
	$frontendProcess = Start-Process -FilePath "npx.cmd" -ArgumentList @("next", "start", "-p", "3000") -WorkingDirectory $frontendPath -RedirectStandardOutput $frontendLog -RedirectStandardError $frontendErrorLog -PassThru -WindowStyle Hidden
	$frontendReady = $false
	for ($attempt = 0; $attempt -lt 30; $attempt++) {
		cmd.exe /c "curl.exe -fsS --max-time 2 http://localhost:3000/login >nul 2>&1"
		if ($LASTEXITCODE -eq 0) { $frontendReady = $true; break }
		Start-Sleep -Seconds 1
	}
	if (-not $frontendReady) { Get-Content -LiteralPath $frontendLog, $frontendErrorLog -ErrorAction SilentlyContinue; throw "Frontend did not start for rewrite smoke." }
	$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
	$loginBody = @{ email = "rehearsal-admin@example.invalid"; password = "RehearsalPassword-Only-Local-123" } | ConvertTo-Json
	$browserHeaders = @{ Origin = "http://localhost:3000" }
	$login = Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/v1/auth/login" -WebSession $session -Headers $browserHeaders -ContentType "application/json" -Body $loginBody
	if (-not $login.success) { throw "Frontend rewrite admin login failed." }
	$me = Invoke-RestMethod -Method Get -Uri "http://localhost:3000/api/v1/auth/me" -WebSession $session
	if ($me.data.roles -notcontains "ADMIN") { throw "Frontend rewrite /auth/me did not return ADMIN." }
	$smokeEmail = "smoke-$([guid]::NewGuid().ToString('N'))@example.com"
	$registerBody = @{ name = "Smoke Pending"; email = $smokeEmail; password = "SmokePassword-123"; studentId = "SMOKE-$([guid]::NewGuid().ToString('N').Substring(0,8))"; department = "CSE"; batch = "2026" } | ConvertTo-Json
	Invoke-RestMethod -Method Post -Uri "http://localhost:5000/api/v1/auth/register/student" -Headers $browserHeaders -ContentType "application/json" -Body $registerBody | Out-Null
	$smokeUserId = Invoke-DbSql "SELECT id FROM users WHERE email = '$smokeEmail';" -Scalar
	Invoke-DbSql "UPDATE users SET ""emailVerifiedAt"" = NOW(), status = 'PENDING_APPROVAL' WHERE id = '$smokeUserId';" | Out-Null
	$approve = Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/v1/admin/users/$smokeUserId/approve" -WebSession $session -Headers $browserHeaders -ContentType "application/json" -Body '{}'
	if ($approve.data.status -ne "ACTIVE") { throw "Frontend rewrite admin approval failed." }
	Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/v1/auth/logout" -WebSession $session -Headers $browserHeaders | Out-Null
	Write-Host "PASS frontend rewrite smoke: login, auth/me, approve, logout"
	Write-Host "REHEARSAL_COMPLETED"
}
finally {
	if ($frontendProcess) { try { taskkill.exe /PID $frontendProcess.Id /T /F *> $null } catch {} }
	if ($backendProcess) { try { taskkill.exe /PID $backendProcess.Id /T /F *> $null } catch {} }
	Remove-Item -LiteralPath $backendLog, $backendErrorLog, $frontendLog, $frontendErrorLog -Force -ErrorAction SilentlyContinue
	docker rm -f $container | Out-Null
}
