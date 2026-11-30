document.addEventListener('DOMContentLoaded', async () => {
    const exportBtn = document.getElementById('exportBtn');
    const spinner = document.getElementById('spinner');
    const btnText = document.getElementById('btnText');
    const statusDiv = document.getElementById('jiraStatus');
    const kpiCheck = document.getElementById('kpiCheck');
    const giaoNvCheck = document.getElementById('giaoNvCheck');
    const FONT_SIZE = 13;       // cỡ chữ chung
    const DATA_FONT_SIZE = 12;  // cỡ chữ dữ liệu cột C, D
    const positionLabel = 'Chức vụ/vị trí: ';
    const positionTitle = 'Backend';

    // Priority name → weight mapping
    const priorityWeightMap = {
        'Lowest': 0, 'Low': 1, 'Medium': 2, 'High': 3, 'Highest': 4
    };

    // Convert Vietnamese name (e.g. "Lê Bảo Nguyên") → PascalCase no diacritics (e.g. "LeBaoNguyen")
    function toPascalCaseNoDiacritics(name) {
        if (!name) return '';
        return name
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd').replace(/Đ/g, 'D')
            .split(/\s+/)
            .filter(Boolean)
            .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
            .join('');
    }

    function showStatus(text, type = 'info') {
        statusDiv.textContent = text;
        statusDiv.className = type;
    }

    // Khoảng thời gian: luôn là tháng hiện tại
    function getMonthRange() {
        const now = new Date();
        const targetMonth = now.getMonth();
        const targetYear = now.getFullYear();

        // Ngày bắt đầu = ngày 1 của tháng, ngày kết thúc = ngày cuối của tháng
        const startDate = new Date(targetYear, targetMonth, 1);
        const endDate = new Date(targetYear, targetMonth + 1, 0);

        return { startDate, endDate, targetMonth, targetYear };
    }

    function setLoading(loading) {
        exportBtn.disabled = loading;
        spinner.classList.toggle('show', loading);
        btnText.textContent = loading ? 'Đang xử lý...' : '🚀 Xuất Excel';
    }

    // Lấy data từ Jira theo loại báo cáo (KPI: task Done trong tháng / Giao NV: task TODO) rồi group Project -> Epic.
    // Trả về null nếu không có task nào.
    async function fetchReportData(isGiaoNv, domain, { fieldsList, epicFieldId, targetEndFieldId }, monthRange) {
        // Format ngày cho JQL (Jira format: yyyy-MM-dd)
        const startDateStr = `${monthRange.startDate.getFullYear()}-${String(monthRange.startDate.getMonth() + 1).padStart(2, '0')}-${String(monthRange.startDate.getDate()).padStart(2, '0')}`;
        const endDateStr = `${monthRange.endDate.getFullYear()}-${String(monthRange.endDate.getMonth() + 1).padStart(2, '0')}-${String(monthRange.endDate.getDate()).padStart(2, '0')}`;

        // Ngày đầu của tháng kế tiếp, dùng "<" để không sót task resolved trong ngày cuối tháng
        const nextDay = new Date(monthRange.endDate.getFullYear(), monthRange.endDate.getMonth(), monthRange.endDate.getDate() + 1);
        const nextDayStr = `${nextDay.getFullYear()}-${String(nextDay.getMonth() + 1).padStart(2, '0')}-${String(nextDay.getDate()).padStart(2, '0')}`;

        // JQL: task của tôi, đã Done, resolved trong tháng hiện tại
        // Tích "Giao NV" -> dùng JQL giao nhiệm vụ (status = TODO); không tích -> JQL task Done trong tháng
        const jql = isGiaoNv
            ? `assignee = currentUser() AND (resolution = Unresolved AND updatedDate >= startOfMonth(-6) OR resolution is not EMPTY AND resolved >= startOfMonth()) AND status = TODO ORDER BY Rank ASC`
            : `assignee = currentUser() AND status = Done AND resolved >= "${startDateStr}" AND resolved < "${nextDayStr}" ORDER BY Rank ASC`;
        const apiUrl = `https://${domain}/rest/api/2/search?jql=${encodeURIComponent(jql)}&maxResults=200&fields=${fieldsList}`;

        // Bước 2: Gọi API lấy danh sách task
        showStatus(`Đang lấy data ${isGiaoNv ? 'Giao NV' : 'KPI'} từ Jira...`, 'info');
        const response = await fetch(apiUrl, { credentials: 'include' });

        if (!response.ok) {
            if (response.status === 401 || response.status === 403) {
                throw new Error('Chưa đăng nhập! Mở tab mới đăng nhập jira.vietnampost.vn trước nhé.');
            }
            throw new Error(`Lỗi API Jira (Mã lỗi: ${response.status})`);
        }

        const data = await response.json();

        if (!data.issues || data.issues.length === 0) {
            return null; // không có task -> bỏ qua sheet này
        }

        // Bước 3: Nhặt tất cả mã Epic từ các task, loại trùng
        showStatus(`Tìm thấy ${data.issues.length} task. Đang lấy thông tin Epic...`, 'info');

        const epicMap = {};       // epicKey → tên Epic
        const epicProjectMap = {}; // epicKey → tên Project của Epic
        if (epicFieldId) {
            const epicKeys = [...new Set(
                data.issues
                    .map(issue => (issue.fields || {})[epicFieldId])
                    .filter(Boolean)
            )];

            if (epicKeys.length > 0) {
                // Bước 4: Ghép mảng key thành JQL và gọi API lấy tên + project của các Epic
                const epicJql = `key in (${epicKeys.join(',')})`;
                const epicApiUrl = `https://${domain}/rest/api/2/search?jql=${encodeURIComponent(epicJql)}&maxResults=${epicKeys.length}&fields=summary,project`;
                try {
                    const epicRes = await fetch(epicApiUrl, { credentials: 'include' });
                    if (epicRes.ok) {
                        const epicData = await epicRes.json();
                        (epicData.issues || []).forEach(epic => {
                            epicMap[epic.key] = epic.fields.summary;
                            epicProjectMap[epic.key] = epic.fields.project ? epic.fields.project.name : '';
                        });
                    }
                } catch (err) {
                    console.warn('Không lấy được tên Epic:', err);
                }
            }
        }

        // Bước 5: Group theo Project → Epic → sort Target End
        const rawRows = data.issues.map(issue => {
            const f = issue.fields || {};
            const epicKey = epicFieldId ? (f[epicFieldId] || '') : '';
            const targetEndRaw = targetEndFieldId ? (f[targetEndFieldId] || '') : '';
            const projectName = epicProjectMap[epicKey] || (f.project ? f.project.name : '');
            return {
                projectName,
                epicKey,
                epicName: epicMap[epicKey] || epicKey,
                targetEndRaw,
                issue,
                fields: f
            };
        });

        // Group theo Epic
        const epicGroups = {};
        rawRows.forEach(row => {
            const key = row.epicKey || '__NO_EPIC__';
            if (!epicGroups[key]) epicGroups[key] = [];
            epicGroups[key].push(row);
        });

        // Sort trong mỗi Epic group theo Target End
        Object.values(epicGroups).forEach(group => {
            group.sort((a, b) => {
                const da = a.targetEndRaw ? new Date(a.targetEndRaw).getTime() : Infinity;
                const db = b.targetEndRaw ? new Date(b.targetEndRaw).getTime() : Infinity;
                return da - db;
            });
        });

        // Group các Epic theo Project
        const projectGroups = {};
        Object.keys(epicGroups).forEach(epicKey => {
            const group = epicGroups[epicKey];
            const projName = group[0].projectName || '__NO_PROJECT__';
            if (!projectGroups[projName]) projectGroups[projName] = [];
            projectGroups[projName].push({ epicKey, rows: group });
        });

        // Sắp xếp: có Project trước, không Project cuối; trong mỗi Project sort Epic theo tên
        const sortedProjectKeys = Object.keys(projectGroups).sort((a, b) => {
            if (a === '__NO_PROJECT__') return 1;
            if (b === '__NO_PROJECT__') return -1;
            return a.localeCompare(b);
        });

        sortedProjectKeys.forEach(projKey => {
            projectGroups[projKey].sort((a, b) => {
                if (a.epicKey === '__NO_EPIC__') return 1;
                if (b.epicKey === '__NO_EPIC__') return -1;
                const nameA = a.rows[0].epicName || '';
                const nameB = b.rows[0].epicName || '';
                return nameA.localeCompare(nameB);
            });
        });

        return { data, projectGroups, sortedProjectKeys };
    }

    // Sheet "Ref" (bảng quy đổi điểm/xếp loại/phòng) — luôn là sheet cuối cùng của workbook
    function buildRefSheet() {
        // ===== TẠO SHEET "Ref" =====

        const refAoa = [
            ['', 'Điểm quy đổi', '', '', '', '', '', '', '', '', '', '', ''],
            ['', '', 'Phức tạp', 'Trung bình', 'Đơn giản', '', 'TT', 'Xếp loại', 'Ký hiệu', 'Điểm đánh giá kết quả công việc', '', 'TT', 'Phòng'],
            ['', 'Mức độ phức tạp', 3, 2, 1, '', 1, 'Hoàn thành xuất sắc', 'HTXS', 'Trên 105 điểm', '', 1, 'PTKD'],
            ['', '', '', '', '', '', 2, 'Hoàn thành tốt', 'HTT', 'Từ trên 100 đến 105 điểm', '', 2, 'PTSP'],
            ['', '', '', '', '', '', 3, 'Hoàn thành', 'HT', 'Từ 85 đến 100 điểm', '', 3, 'PTPM'],
            ['', '', '', '', '', '', 4, 'Không hoàn thành', 'KHT', 'Dưới 85 điểm', '', 4, 'TCKH'],
            ['', '', '', '', '', '', '', '', '', '', '', 5, 'ĐS'],
            ['', '', '', '', '', '', '', '', '', '', '', 6, 'THPCRR'],
            ['', '', '', '', '', '', '', '', '', '', '', 7, 'KTDV'],
        ];
        const refSheet = XLSX.utils.aoa_to_sheet(refAoa);
        const refBorderThin = {
            top: { style: 'thin', color: { rgb: '000000' } },
            bottom: { style: 'thin', color: { rgb: '000000' } },
            left: { style: 'thin', color: { rgb: '000000' } },
            right: { style: 'thin', color: { rgb: '000000' } }
        };

        // Style cơ bản cho sheet Ref: bold tiêu đề + border cho các bảng
        const refRange = XLSX.utils.decode_range(refSheet['!ref']);
        for (let R = refRange.s.r; R <= refRange.e.r; R++) {
            for (let C = refRange.s.c; C <= refRange.e.c; C++) {
                const addr = XLSX.utils.encode_cell({ r: R, c: C });
                if (!refSheet[addr]) continue;
                const isHeaderRow = R === 1; // "TT/Xếp loại/Ký hiệu/..." và "TT/Phòng"
                const isLabelCell = (R === 0 && C === 1) || (R === 2 && C === 1); // "Điểm quy đổi", "Mức độ phức tạp"
                const inBox1 = C >= 1 && C <= 4 && R >= 1 && R <= 2; // B2:E3
                const inXepLoaiTable = C >= 6 && C <= 9 && R >= 1 && R <= 5; // G2:J6
                const inPhongTable = C >= 11 && C <= 12 && R >= 1 && R <= 8; // L2:M9
                const inBox2 = C >= 1 && C <= 4 && R >= 4 && R <= 5; // B5:E6
                const inBox3 = C >= 1 && C <= 4 && R >= 7 && R <= 8; // B8:E9

                refSheet[addr].s = {
                    font: { sz: FONT_SIZE, name: 'Times New Roman', bold: isHeaderRow || isLabelCell },
                    alignment: { horizontal: (C === 1 && !isHeaderRow) ? 'left' : 'center', vertical: 'center', wrapText: true },
                    border: (inBox1 || inXepLoaiTable || inPhongTable || inBox2 || inBox3) ? refBorderThin : undefined,
                };
            }
        }
        refSheet['!cols'] = [
            { wch: 3 }, { wch: 18 }, { wch: 10 }, { wch: 11 }, { wch: 10 }, { wch: 3 },
            { wch: 5 }, { wch: 20 }, { wch: 9 }, { wch: 28 }, { wch: 3 }, { wch: 5 }, { wch: 10 }
        ];
        return refSheet;
    }

    // Dựng 1 worksheet báo cáo (KPI hoặc Giao NV). Giao NV: tháng sau, tiêu đề GIAO NHIỆM VỤ, xóa cột L/M.
    function buildReportSheet(isGiaoNv, data, projectGroups, sortedProjectKeys, monthRange) {
        // Cấu trúc Excel: 13 cột (A-M)
        const TOTAL_COLS = 14;
        const HEADER_ROWS = 8; // 3 info + 3 header + 2 summary (A, I)
        
        // ===== BUILD EXCEL STRUCTURE =====
        // Tháng/năm của báo cáo: Giao NV -> tháng sau (new Date tự xử lý qua năm mới); bình thường -> tháng hiện tại
        const reportDate = new Date(monthRange.targetYear, monthRange.targetMonth + (isGiaoNv ? 1 : 0), 1);
        const reportMonth = reportDate.getMonth() + 1;
        const reportYear = reportDate.getFullYear();
        const monthYear = `THÁNG ${String(reportMonth).padStart(2, '0')}/${reportYear}`;
        const userName = data.issues[0]?.fields?.assignee?.displayName || '';
        
        const aoa = [];
        const merges = [];
        
        // Row 0: Tiêu đề chính (Excel Row 1)
        aoa.push([`${isGiaoNv ? 'GIAO NHIỆM VỤ' : 'ĐÁNH GIÁ'} KPI CBNV - ${monthYear}`, ...new Array(TOTAL_COLS - 1).fill('')]);
        
        // Row 1: Chức vụ (Excel Row 2)
        aoa.push([positionLabel + positionTitle, ...new Array(TOTAL_COLS - 1).fill('')]);
        
        // Row 2: Họ tên + Phòng (Excel Row 3)
        aoa.push([
            'Họ và tên: ', '', // A-B
            userName, // C
            '', // D
            'Phòng: ', // E
            'Phát triển phần mềm và Khai thác Dữ liệu (PTPM)', // F
            '' // G-M
        ]);
        
        // Row 4: Header tier 1 (Excel Row 4)
        aoa.push([
            'TT', 'Mảng công việc/Nhóm Dự án', 'Công việc', 'Kết quả dự kiến đạt được',
            'Thời hạn', 'Trọng số',
            'Mục tiêu', '', '', // G-I
            'Công thức', // J
            'Thực hiện', '', '',  // K-M
            'Ghi chú'  // N
        ]);
        
        // Row 5: Header tier 2 (Excel Row 5)
        aoa.push([
            '', '', '', '', '', '', // A-F
            'Mức độ phức tạp', 'Tiến độ hoàn thành', 'Chất lượng hoàn thành', // G-I
            '', // J
            '', '', '',  // K-M (values moved to Row 6)
            ''  // N
        ]);
        
        // Row 6: Header tier 3 (Excel Row 6)
        aoa.push([
            '', '', '', '', '', '', // A-F
            '', '', '', // G-I
            '', // J
            'Giao', 'Kết quả thực hiện', 'Thành điểm',  // K-M (from Row 5)
            ''  // N
        ]);
        
        // Row 7: A - CÔNG VIỆC THÁNG (Excel Row 7) - nền vàng #FFE699
        // Công thức tổng SUMPRODUCT sẽ được build SAU khi đã tính được dataRangeEnd
        // (vì trần dưới phụ thuộc số task Jira nhận vào, chưa biết tại thời điểm này).
        // Hiện push dòng với placeholder '{RANGE_END}' — sẽ replace ngay sau.
        aoa.push([
            'A', 'CÔNG VIỆC THÁNG', '', '', '', '90,00%', '', '', '', '',
            1, '', '__SUMPRODUCT_PLACEHOLDER__', ''
        ]);
        
        // Row 7: I - Tiến độ triển khai các nhiệm vụ trọng tâm (Excel Row 8)
        aoa.push([
            'I', 'Tiến độ triển khai các nhiệm vụ trọng tâm', ...new Array(TOTAL_COLS - 2).fill('')
        ]);
        
        // ===== PART I: Jira Tasks (Excel Rows 9-24) =====
        const dataRows = [];
        let stt = 1;
        const partIStartRow = aoa.length;

        // ===== Tính trần dưới của range SUMPRODUCT (placeholder, sẽ gán lại sau khi push xong dataRows) =====
        // Trần trên cố định = 9 (Excel row đầu của data, 1-based)
        // Trần dưới x = n + 15 (tổng quát theo số task nhận vào)
        //   trong đó n = dataRows.length (số Jira tasks thực tế, không padding)
        const DATA_RANGE_START = 9; // Excel row 1-based, cố định
        let dataRangeEnd = 0; // sẽ gán = dataRows.length + 15 ngay sau vòng forEach

        // ===== Helper: Công thức tính trọng số (Cột J) =====
        // Áp dụng cho các rows có G/H/I values:
        //   Part I (Jira tasks): rows 9 → 9+n-1 (n = dataRows.length)
        //   Part II tasks:       rows n+10, n+11, n+12
        //   Part III task:       row n+14
        // Range tổng quát: $G$9:$G${end}, $H$9:$H${end}, $I$9:$I${end}
        //   - Trần trên (9) cố định = Excel row đầu của data
        //   - Trần dưới (end) = n + 15 (x = n + 15)
        // Công thức: = G{r}*H{r}*I{r} / SUMPRODUCT($G$9:$G${end}, $H$9:$H${end}, $I$9:$I${end})
        //
        // Lưu ý: closure capture dataRangeEnd theo tham chiếu (let), nên khi helper được
        // gọi trong vòng forEach, nó sẽ đọc giá trị mới nhất của dataRangeEnd.
        const buildWeightFormula = (excelRow) =>
            `=G${excelRow}*H${excelRow}*I${excelRow}/SUMPRODUCT($G$${DATA_RANGE_START}:$G$${dataRangeEnd},$H$${DATA_RANGE_START}:$H$${dataRangeEnd},$I$${DATA_RANGE_START}:$I$${dataRangeEnd})`;

        sortedProjectKeys.forEach(projKey => {
            const epicsInProject = projectGroups[projKey];
            const projectStartRow = dataRows.length;
            let projectRowCount = 0;
            const projectStt = stt++; // mỗi Project 1 số TT

            epicsInProject.forEach((epicGroup, epicIdx) => {
                const epicStartRow = dataRows.length;

                epicGroup.rows.forEach((row, rowIdx) => {
                    const f = row.fields;
                    const priName = f.priority ? f.priority.name : '';
                    const deadline = /^(\d{4})-(\d{2})-(\d{2})(?:T|$)/.exec(row.targetEndRaw);
                    // Excel row của task = partIStartRow (0-index) + dataRows.length (0-index) + 1 (vì data bắt đầu từ Excel row 9)
                    // partIStartRow = HEADER_ROWS = 8 (0-index), tức Excel row 9
                    // excelRow = partIStartRow + dataRows.length + 1 = 8 + dataRows.length + 1 = 9 + dataRows.length
                    const excelRow = partIStartRow + dataRows.length + 1;
                    dataRows.push({
                        excelRow, // metadata để build formula sau khi biết dataRangeEnd
                        row: [
                            (epicIdx === 0 && rowIdx === 0) ? projectStt : '', // A: TT (chỉ dòng đầu của Project)
                            (epicIdx === 0 && rowIdx === 0) ? (projKey !== '__NO_PROJECT__' ? projKey : '') : '', // B: Mảng CVNDA
                            rowIdx === 0 ? row.epicName : '', // C: Công việc
                            [(row.issue.key || ''), (f.summary || '')].filter(Boolean).join(' - '), // D: Kết quả dự kiến
                            deadline ? `${deadline[3]}/${deadline[2]}/${deadline[1]}` : '', // E: Thời hạn
                            '__WEIGHT_PLACEHOLDER__', // F: Trọng số — sẽ gán sau khi biết dataRangeEnd
                            priorityWeightMap[priName] != null ? priorityWeightMap[priName] : '', // G: Mức độ phức tạp
                            1, // H: Tiến độ HT
                            1, // I: CL HT
                            '', // J: Công thức (=G{r}*H{r}*I{r}/SUMPRODUCT(...))
                            1, // K: Giao (1)
                            1, // L: Kết quả TH
                            1, // M: Thành điểm (0%)
                            '', // N: Ghi chú
                        ]
                    });
                    projectRowCount++;
                });

                // Merge cột C nếu epic group > 1 dòng
                if (epicGroup.rows.length > 1) {
                    merges.push({
                        s: { r: epicStartRow + partIStartRow, c: 2 },
                        e: { r: epicStartRow + epicGroup.rows.length - 1 + partIStartRow, c: 2 }
                    });
                }
            });

            // Merge cột A (TT) và cột B (Mảng CV) nếu project > 1 dòng
            if (projectRowCount > 1) {
                merges.push({
                    s: { r: projectStartRow + partIStartRow, c: 0 },
                    e: { r: projectStartRow + projectRowCount - 1 + partIStartRow, c: 0 }
                });
                merges.push({
                    s: { r: projectStartRow + partIStartRow, c: 1 },
                    e: { r: projectStartRow + projectRowCount - 1 + partIStartRow, c: 1 }
                });
            }
        });
        
        // Add Jira tasks to aoa (flatten từ {excelRow, row} → row array)
        aoa.push(...dataRows.map(d => d.row));

        const partIEndRow = aoa.length - 1; // Index của dòng cuối Part I (số dòng = số task Jira, không padding)

        // ===== Gán lại dataRangeEnd sau khi dataRows đã được push đầy đủ =====
        // x = n + 15, trong đó n = dataRows.length (số Jira tasks)
        const x = dataRows.length + 15;
        dataRangeEnd = x; // Excel row 1-based

        // Replace placeholder cột F trong các Jira tasks (dataRows)
        // bằng công thức buildWeightFormula(excelRow) với dataRangeEnd đã biết.
        // Đồng thời replace placeholder trong row 7 (CÔNG VIỆC THÁNG, aoa[6], col M = index 12)
        // bằng công thức SUMPRODUCT tổng.
        // Pattern: =SUMPRODUCT(K9:K{end},M9:M{end},$F$9:$F{end})/K7
        dataRows.forEach(d => {
            d.row[5] = buildWeightFormula(d.excelRow); // col F (index 5)
        });
        aoa[6][12] = `=SUMPRODUCT(K${DATA_RANGE_START}:K${dataRangeEnd},M${DATA_RANGE_START}:M${dataRangeEnd},$F$${DATA_RANGE_START}:$F$${dataRangeEnd})/K7`;
        
        // Calculate dynamic row indices BEFORE using them
        const partIIStart = partIEndRow + 1; // Row n+9: II summary
        const partII_1 = partIIStart + 1; // Row n+10: Nhiệm vụ thường xuyên 1
        const partII_2 = partIIStart + 2; // Row n+11: Nhiệm vụ thường xuyên 2
        const partII_3 = partIIStart + 3; // Row n+12: Nhiệm vụ thường xuyên 3
        const partIIIStart = partIIStart + 4; // Row n+13: III summary
        const partIII_1 = partIIStart + 5; // Row n+14: Nhiệm vụ phát sinh
        const partBStart = partIIStart + 6; // Row n+15: B summary
        const partB_1 = partIIStart + 7; // Row n+16: Tinh thần chủ động
        const partB_2 = partIIStart + 8; // Row n+17: Hợp tác
        const partB_3 = partIIStart + 9; // Row n+18: Chấp hành
        const summaryTotalRow = partIIStart + 10; // Row n+19: Tổng điểm đề xuất
        const summaryPlusMinusRow = partIIStart + 11; // Row n+20: Cộng/trừ điểm
        const summaryFinalRow = partIIStart + 12; // Row n+21: Tổng điểm sau điều chỉnh
        const summaryGradeRow = partIIStart + 13; // Row n+22: Xếp loại

        // ===== PART II: Tiến độ nhiệm vụ thường xuyên (Excel Rows n+9 to n+12) =====
        aoa.push([
            'II', 'Tiến độ triển khai các nhiệm vụ thường xuyên', ...new Array(TOTAL_COLS - 2).fill('')
        ]);

        // Row n+10: Nhiệm vụ thường xuyên 1 (Excel row partII_1 + 1)
        const partII_1_excel = partII_1 + 1;
        aoa.push([
            1, 'Thực hiện hoàn thiện hệ thống, nhận yêu cầu, xử lý các lỗi phát sinh',
            '', '', 'Hàng ngày', buildWeightFormula(partII_1_excel), 2, 1, 1, '', 1, 1,
            1, ''
        ]);

        // Row n+11: Nhiệm vụ thường xuyên 2
        const partII_2_excel = partII_2 + 1;
        aoa.push([
            2, 'Hỗ trợ đội test thực hiện kiểm thử các tính năng',
            '', '', 'Hàng ngày', buildWeightFormula(partII_2_excel), 2, 1, 1, '', 1, 1,
            1, ''
        ]);

        // Row n+12: Nhiệm vụ thường xuyên 3
        const partII_3_excel = partII_3 + 1;
        aoa.push([
            3, 'Tìm hiểu, nghiên cứu các tài liệu được giao',
            '', '', 'Hàng ngày', buildWeightFormula(partII_3_excel), 2, 1, 1, '', 1, 1,
            1, ''
        ]);
        
        // ===== PART III: Tiến độ nhiệm vụ phát sinh (Excel Rows n+13 to n+14) =====
        aoa.push([
            'III', 'Tiến độ triển khai các nhiệm vụ phát sinh', ...new Array(TOTAL_COLS - 2).fill('')
        ]);
        
        // Row n+14: Nhiệm vụ phát sinh
        const partIII_1_excel = partIII_1 + 1;
        aoa.push([
            '1', 'Update, hoàn thiện hệ thống và xử lý các lỗi phát sinh',
            '', '', 'Hàng ngày', buildWeightFormula(partIII_1_excel), 2, 1, 1, '', 1, 1,
            1, ''
        ]);
        
        // ===== PART B: Phối hợp với các đơn vị khác (Excel Rows n+15 to n+18) =====
        aoa.push([
            'B', 'PHỐI HỢP VỚI CÁC ĐƠN VỊ KHÁC', '', '', '', '10,00%', '', '', '', '', '', '', 1, ''
        ]);
        
        // Row n+16: Tinh thần chủ động
        aoa.push([
            1, 'Tinh thần chủ động trong công việc',
            '', '', '', '', '', '', '', '', '', '', ''
        ]);
        
        // Row n+17: Hợp tác
        aoa.push([
            2, 'Hợp tác và làm việc nhóm',
            '', '', '', '', '', '', '', '', '', '', ''
        ]);
        
        // Row n+18: Chấp hành
        aoa.push([
            3, 'Chấp hành nội quy, quy định của TCT',
            '', '', '', '', '', '', '', '', '', '', ''
        ]);
        
        // ===== SUMMARY SECTION (Excel Rows n+19 to n+22) =====
        // Row n+19: Tổng điểm đề xuất = M7*F7 + Mx*Fx với x = số task + 15
        //   M7 = Thành điểm CÔNG VIỆC THÁNG (từ SUMPRODUCT)
        //   F7 = Trọng số 90%
        //   Mx = Thành điểm row n+15 (B - PHỐI HỢP = 100%)
        //   Fx = Trọng số 10%
        const summaryTotalExcel = summaryTotalRow + 1;
        const aRowExcel = 7; // Excel row 7 = "A - CÔNG VIỆC THÁNG"
        aoa.push([
            'Tổng điểm đề xuất của đơn vị', '',
            '', '', '', '', '', '', '', '', '', '',
            { f: `M${aRowExcel}*$F$${aRowExcel}+M${dataRangeEnd}*$F$${dataRangeEnd}` }, ''
        ]);

        // Row n+20: Cộng/trừ điểm (user điền tay vào col M)
        aoa.push([
            'Cộng/trừ điểm', '',
            '', '', '', '', '', '', '', '', '', '', ''
        ]);

        // Row n+21: Tổng điểm sau điều chỉnh = SUM(M(n+19):M(n+20))
        const summaryFinalExcel = summaryFinalRow + 1;
        const summaryPlusMinusExcel = summaryPlusMinusRow + 1;
        aoa.push([
            'TỔNG ĐIỂM SAU ĐIỀU CHỈNH', '',
            '', '', '', '', '', '', '', '', '', '',
            { f: `SUM(M${summaryTotalExcel}:M${summaryPlusMinusExcel})` }, ''
        ]);

        // Row n+22: Xếp loại (với công thức IF tham chiếu summaryFinalExcel)
        const monthStr = `${String(monthRange.targetMonth + 1).padStart(2, '0')}_${monthRange.targetYear}`;
        aoa.push([
            'XẾP LOẠI', '',
            '', '', '', '', '', '', '', '', '', '', `=IF(M${summaryFinalExcel}>1.05,'Ref'!$I$3,IF(M${summaryFinalExcel}>1,'Ref'!$I$4,IF(M${summaryFinalExcel}>=0.85,'Ref'!$I$5,'Ref'!$I$6)))`, ''
        ]);
        
        // ===== MERGES =====
        // Info rows
        merges.push(
            { s: { r: 0, c: 0 }, e: { r: 0, c: TOTAL_COLS - 1 } }, // Row 1: Title A-N
            { s: { r: 1, c: 0 }, e: { r: 1, c: TOTAL_COLS - 1 } }, // Row 2: Chức vụ A-N
            { s: { r: 2, c: 0 }, e: { r: 2, c: 1 } },              // Row 3: "Họ và tên:" A-B
            { s: { r: 2, c: 5 }, e: { r: 2, c: TOTAL_COLS - 1 } }  // Row 3: Tên phòng F-N
        );
        
        // Header vertical merges (Rows 3-5): A4:A6, B4:B6, C4:C6, D4:D6, E4:E6, F4:F6
        [0, 1, 2, 3, 4, 5].forEach(c => {
            merges.push({ s: { r: 3, c }, e: { r: 5, c } });
        });
        
        // Header vertical merges for J (Rows 3-5): J4:J6
        merges.push({ s: { r: 3, c: 9 }, e: { r: 5, c: 9 } });
        
        // Header vertical merge for "Ghi chú" (Rows 3-5): N4:N6
        merges.push({ s: { r: 3, c: 13 }, e: { r: 5, c: 13 } });
        
        // Header horizontal merge for "Mục tiêu" (Row 3): G4:I4
        merges.push({ s: { r: 3, c: 6 }, e: { r: 3, c: 8 } });

        // Header vertical merges for Mục tiêu sub-headers (Rows 4-5): G5:G6, H5:H6, I5:I6
        [6, 7, 8].forEach(c => {
            merges.push({ s: { r: 4, c }, e: { r: 5, c } });
        });
        
        // Header merge for K4:M5 (Thực hiện sub-headers)
        merges.push({ s: { r: 3, c: 10 }, e: { r: 4, c: 12 } });
        
        // Summary rows A & I — no merge, keep label in col A and text in col B
        
        // Dynamic merges for Part B and Summary sections
        merges.push(
            { s: { r: partBStart, c: 5 }, e: { r: partBStart, c: 5 } },        // Row n+15: F - Trọng số 10%
            { s: { r: partBStart, c: 12 }, e: { r: partBStart, c: 12 } },      // Row n+15: M - 1
            // Summary rows: A:B merge for rows n+19 to n+22
            { s: { r: summaryTotalRow, c: 0 }, e: { r: summaryTotalRow, c: 1 } },
            { s: { r: summaryPlusMinusRow, c: 0 }, e: { r: summaryPlusMinusRow, c: 1 } },
            { s: { r: summaryFinalRow, c: 0 }, e: { r: summaryFinalRow, c: 1 } },
            { s: { r: summaryGradeRow, c: 0 }, e: { r: summaryGradeRow, c: 1 } }
        );
        
        // ===== SIGNATURE ROWS =====
        // Calculate signature row indices for merges
        // summaryGradeRow = XẾP LOẠI row
        // +1 empty row -> +2 header (chức vụ) -> +3,+4,+5 empty rows -> +6 name row
        const signatureHeaderRow = summaryGradeRow + 2;
        const signatureNameRow = summaryGradeRow + 6;

        // 1 empty row before signature header
        aoa.push(new Array(TOTAL_COLS).fill(''));

        // Signature row header (chức vụ/vị trí)
        aoa.push([
            '', 'NGƯỜI LẬP', 'PHÓ TRƯỞNG PHÒNG PHỤ TRÁCH', '', '', '', '', '', 'TRƯỞNG PHÒNG', '', '', '', '', ''
        ]);

        // 3 empty rows between header and names
        aoa.push(new Array(TOTAL_COLS).fill(''));
        aoa.push(new Array(TOTAL_COLS).fill(''));
        aoa.push(new Array(TOTAL_COLS).fill(''));

        // Signature row with names (họ tên)
        aoa.push([
            '', userName, 'Phạm Huy Luật', '', '', '', '', '', 'Đoàn Quang Hòa', '', '', '', '', ''
        ]);
        
        const EXTRA_COLS = 8;
        const GHI_CHU_OLD_IDX = 13; // N cũ (Ghi chú) -> sẽ thành V
        aoa.forEach(row => {
            if (row.length > GHI_CHU_OLD_IDX) {
                row.splice(GHI_CHU_OLD_IDX, 0, ...new Array(EXTRA_COLS).fill(''));
            }
        });
        // Tiêu đề tier 3 (Excel row 6): N, O, P
        aoa[5][13] = 'Giao';
        aoa[5][14] = 'Thực hiện';
        aoa[5][15] = 'Kết quả';
        // ===== Giao NV: xóa data cột L (Kết quả thực hiện) và M (Thành điểm) =====
        // Giữ nguyên dòng tiêu đề (aoa[0..5]); xóa từ dòng "A - CÔNG VIỆC THÁNG" tới dòng "XẾP LOẠI",
        // gồm cả các ô công thức tổng điểm/xếp loại ở cột M (vì chúng chỉ có nghĩa khi đã có kết quả).
        if (isGiaoNv) {
            const RESULT_COL = 11; // L: Kết quả thực hiện
            const SCORE_COL = 12;  // M: Thành điểm
            for (let R = 6; R <= summaryGradeRow; R++) {
                aoa[R][RESULT_COL] = '';
                aoa[R][SCORE_COL] = '';
            }
        }

        // ===== BUILD WORKSHEET =====
        // Quan trọng: phải tạo worksheet SAU khi toàn bộ aoa (kể cả 2 dòng chữ ký) đã được push xong,
        // vì aoa_to_sheet() chỉ đọc snapshot của aoa tại thời điểm gọi.
        const worksheet = XLSX.utils.aoa_to_sheet(aoa);
        const sheetName = `${String(reportMonth).padStart(2, '0')}_${reportYear}`;


        Object.keys(worksheet).forEach((addr) => {
            if (addr[0] === '!') return;
            const cell = worksheet[addr];
            if (cell && typeof cell.v === 'string' && cell.v.startsWith('=')) {
                cell.f = cell.v.slice(1);
                delete cell.v;
                delete cell.t;
            }
        });
        
        // Signature merges
        merges.push(
            // Signature header row
            { s: { r: signatureHeaderRow, c: 3 }, e: { r: signatureHeaderRow, c: 3 } }, // D: NGƯỜI LẬP
            { s: { r: signatureHeaderRow, c: 4 }, e: { r: signatureHeaderRow, c: 5 } }, // E:F: PHÓ TRƯỞNG PHÒNG PHỤ TRÁCH
            { s: { r: signatureHeaderRow, c: 8 }, e: { r: signatureHeaderRow, c: 11 } }, // I:L: TRƯỞNG PHÒNG
            // Signature name row
            { s: { r: signatureNameRow, c: 3 }, e: { r: signatureNameRow, c: 3 } }, // D: userName
            { s: { r: signatureNameRow, c: 4 }, e: { r: signatureNameRow, c: 5 } }, // E:F: Phạm Huy Luật
            { s: { r: signatureNameRow, c: 8 }, e: { r: signatureNameRow, c: 11 } }  // I:L: Đoàn Quang Hòa
        );

        // Dịch các merge chạm tới cột Ghi chú (c >= 13) sang phải 8 cột
        merges.forEach(m => {
            if (m.s.c >= 13) m.s.c += EXTRA_COLS;
            if (m.e.c >= 13) m.e.c += EXTRA_COLS;
        });

        // Merge mới N5:P5 (đặt SAU vòng dịch để không bị cộng thêm 8 cột)
        merges.push({ s: { r: 4, c: 13 }, e: { r: 4, c: 15 } });

        // Assign merges to worksheet
        worksheet['!merges'] = merges;

        worksheet['!cols'] = [
            { wch: 8 },  // A: TT
            { wch: 52 }, // B: Mảng CVNDA
            { wch: 50 }, // C: Công việc
            { wch: 50 }, // D: Kết quả dự kiến
            { wch: 16 }, // E: Thời hạn
            { wch: 13 }, // F: Trọng số
            { wch: 13 }, // G: Mức độ phức tạp
            { wch: 13 }, // H: Tiến độ
            { wch: 13 }, // I: Chất lượng
            { wch: 0, hidden: true},  // J: Công thức
            { wch: 12 }, // K: Giao
            { wch: 12 }, // L: Kết quả TH
            { wch: 12 }, // M: Thành điểm
                // 8 cột mới N → U
            { wch: 10.14, hidden: true}, { wch: 12 , hidden: true}, { wch: 10.14 , hidden: true},
            { wch: 8 , hidden: true}, { wch: 8 , hidden: true}, { wch: 8, hidden: true }, { wch: 8 , hidden: true}, { wch: 8, hidden: true},
            { wch: 20.00 }, // V: Ghi chú
        ];
        
        // ===== ROW HEIGHTS =====
        worksheet['!rows'] = [
            { hpt: 30 },   // Row 1: Title
            { hpt: 20 },   // Row 2: Chức vụ
            { hpt: 20 },   // Row 3: Họ tên
            { hpt: 20 },   // Row 4: Header tier 1
            { hpt: 20 },   // Row 5: Header tier 2
            { hpt: 35 },   // Row 6: Header tier 3
            { hpt: 37.5 }, // Row 7: A - CÔNG VIỆC THÁNG (nền vàng)
            { hpt: 37.5 }, // Row 8: I - Tiến độ...
        ];
        
        // ===== STYLING =====
        const borderThin = {
            top: { style: 'thin', color: { rgb: '000000' } },
            bottom: { style: 'thin', color: { rgb: '000000' } },
            left: { style: 'thin', color: { rgb: '000000' } },
            right: { style: 'thin', color: { rgb: '000000' } }
        };
        
        const baseAlign = { horizontal: 'center', vertical: 'center', wrapText: true };
        
        const range = XLSX.utils.decode_range(worksheet['!ref']);
        
        for (let R = range.s.r; R <= range.e.r; R++) {
            for (let C = range.s.c; C <= range.e.c; C++) {
                const addr = XLSX.utils.encode_cell({ r: R, c: C });
                if (!worksheet[addr]) worksheet[addr] = { v: '', t: 's' };
                
                let cellStyle = { alignment: baseAlign, border: borderThin };
                
                // Row 1: Tiêu đề - không border
                if (R === 0) {
                    cellStyle.font = { bold: true, sz: FONT_SIZE, name: 'Times New Roman' };
                    cellStyle.alignment = { ...baseAlign };
                    delete cellStyle.border;
                }
                // Row 2: Chức vụ - không border
                else if (R === 1) {
                    cellStyle.font = { sz: FONT_SIZE, name: 'Times New Roman' };
                    cellStyle.alignment = { ...baseAlign };
                    delete cellStyle.border;
                }
                // Row 3: Họ tên + Phòng - không border
                else if (R === 2) {
                    const isBoldCell = C === 2 || C === 5;
                    cellStyle.font = { sz: FONT_SIZE, name: 'Times New Roman', bold: isBoldCell };
                    cellStyle.alignment = { ...baseAlign, horizontal: C === 0 || C === 4 ? 'right' : 'left' };
                    delete cellStyle.border;
                }
                // Row 4-6: Header tiers - nền TRẮNG, chữ đen Times New Roman 10pt
                else if (R >= 3 && R <= 5) {
                    cellStyle.font = { bold: true, color: { rgb: '000000' }, sz: FONT_SIZE, name: 'Times New Roman' };
                    cellStyle.fill = { fgColor: { rgb: 'FFFFFF' } };
                    cellStyle.border = borderThin;
                }
                // Row 7: A - CÔNG VIỆC THÁNG - nền VÀNG NHẠT #FFE699
                else if (R === 6) {
                    cellStyle.font = { bold: true, sz: FONT_SIZE, name: 'Times New Roman' };
                    cellStyle.fill = { fgColor: { rgb: 'FFE699' } };
                    cellStyle.border = borderThin;
                }
                // Row 8: I - Tiến độ triển khai - nền TRẮNG
                else if (R === 7) {
                    cellStyle.font = { bold: true, sz: FONT_SIZE, name: 'Times New Roman' };
                    cellStyle.fill = { fgColor: { rgb: 'FFFFFF' } };
                    cellStyle.border = borderThin;
                }
                // Part II summary row (row n+9) - nền trắng
                else if (R === partIIStart) {
                    cellStyle.font = { bold: true, sz: FONT_SIZE, name: 'Times New Roman' };
                    cellStyle.fill = { fgColor: { rgb: 'FFFFFF' } };
                    cellStyle.border = borderThin;
                    if (C === 0) {
                        cellStyle.alignment = { horizontal: 'center', vertical: 'center' };
                    } else if (C === 1) {
                        cellStyle.alignment = { horizontal: 'left', vertical: 'center' };
                    }
                }
                // Part II tasks (rows n+10, n+11, n+12) - nền trắng
                else if (R === partII_1 || R === partII_2 || R === partII_3) {
                    cellStyle.font = { sz: FONT_SIZE, name: 'Times New Roman' };
                    cellStyle.fill = { fgColor: { rgb: 'FFFFFF' } };
                    if (C === 1) {
                        cellStyle.alignment = { horizontal: 'left', vertical: 'center', wrapText: true };
                        cellStyle.font = { sz: FONT_SIZE, name: 'Times New Roman', bold: true };
                    }
                }
                // Part III summary row (row n+13) - nền trắng
                else if (R === partIIIStart) {
                    cellStyle.font = { bold: true, sz: FONT_SIZE, name: 'Times New Roman' };
                    cellStyle.fill = { fgColor: { rgb: 'FFFFFF' } };
                    cellStyle.border = borderThin;
                    if (C === 0) {
                        cellStyle.alignment = { horizontal: 'center', vertical: 'center' };
                    } else if (C === 1) {
                        cellStyle.alignment = { horizontal: 'left', vertical: 'center' };
                    }
                }
                // Part III task (row n+14) - nền trắng
                else if (R === partIII_1) {
                    cellStyle.font = { sz: FONT_SIZE, name: 'Times New Roman' };
                    cellStyle.fill = { fgColor: { rgb: 'FFFFFF' } };
                    if (C === 1) {
                        cellStyle.alignment = { horizontal: 'left', vertical: 'center', wrapText: true };
                        cellStyle.font = { sz: FONT_SIZE, name: 'Times New Roman', bold: true };
                    }
                }
                // Part B header (row n+15) - nền VÀNG NHẠT #FFE699
                else if (R === partBStart) {
                    cellStyle.font = { bold: true, sz: FONT_SIZE, name: 'Times New Roman' };
                    cellStyle.fill = { fgColor: { rgb: 'FFE699' } };
                    cellStyle.border = borderThin;
                }
                // Part B sub-items (rows n+16, n+17, n+18) - nền trắng
                else if (R === partB_1 || R === partB_2 || R === partB_3) {
                    cellStyle.font = { sz: FONT_SIZE, name: 'Times New Roman' };
                    cellStyle.fill = { fgColor: { rgb: 'FFFFFF' } };
                    if (C === 0) {
                        cellStyle.alignment = { horizontal: 'center', vertical: 'center' };
                    } else if (C === 1) {
                        cellStyle.alignment = { horizontal: 'left', vertical: 'center', wrapText: true };
                        cellStyle.font = { sz: FONT_SIZE, name: 'Times New Roman', bold: true };
                    }
                }
                // Summary rows n+19, n+20, n+21, n+22 - nền XANH LÁ #92D050
                else if (R === summaryTotalRow || R === summaryPlusMinusRow || R === summaryFinalRow || R === summaryGradeRow) {
                    cellStyle.font = { bold: true, sz: FONT_SIZE, name: 'Times New Roman' };
                    cellStyle.fill = { fgColor: { rgb: '92D050' } };
                    cellStyle.border = borderThin;
                }
                // Empty row between Xếp loại and Chức vụ/vị trí - NO BORDER
                else if (R === summaryGradeRow + 1) {
                    cellStyle.font = { sz: FONT_SIZE, name: 'Times New Roman' };
                    delete cellStyle.fill;
                    delete cellStyle.border;
                }
                // Signature rows - NO FILL, NO BORDER, BOLD
                else if (R >= signatureHeaderRow && R <= signatureNameRow) {
                    cellStyle.font = { sz: FONT_SIZE, name: 'Times New Roman', bold: true };
                    cellStyle.alignment = { horizontal: 'center', vertical: 'center' };
                    delete cellStyle.fill;
                    delete cellStyle.border;
                }
                // Data rows (Jira tasks + static content rows) - nền trắng
                else {
                    cellStyle.font = { sz: FONT_SIZE, name: 'Times New Roman' };
                    cellStyle.fill = { fgColor: { rgb: 'FFFFFF' } };
                    if (C === 1) {
                        // Cột B: Mảng công việc/Nhóm Dự án -> in đậm
                        cellStyle.font = { sz: FONT_SIZE, name: 'Times New Roman', bold: true };
                    }
                    if (C === 2 || C === 3) {
                        cellStyle.alignment = { horizontal: 'left', vertical: 'center', wrapText: true };
                    }
                }

                worksheet[addr].s = cellStyle;

                // ===== Cỡ chữ riêng =====
                // Dữ liệu cột C (Công việc) và D (Kết quả dự kiến) → 12, không gồm header
                if ((C === 2 || C === 3) && R >= HEADER_ROWS && R <= summaryGradeRow) {
                    worksheet[addr].s.font = { ...worksheet[addr].s.font, sz: DATA_FONT_SIZE };
                }
                // ===== Format Column F (Trọng số) as Percentage = 2 decimal =====
                if (C === 5) {
                    worksheet[addr].s.numFmt = '0.00%';
                }
                // ===== Format Cột K, L, M (Giao, Thực hiện, Kết quả) as Percentage = 0 decimal =====
                // K (col 10): Giao
                // L (col 11): Thực hiện
                // M (col 12): Kết quả / Thành điểm
                if (C === 10 || C === 11 || C === 12) {
                    worksheet[addr].s.numFmt = '0%';
                }
                if (C === 11 || C === 12) {
                    // Bỏ qua các dòng thông tin đầu (tiêu đề, chức vụ, họ tên) và dòng chữ ký
                    const isInfoRow = R <= 2;
                    const isSignatureRow = R >= signatureHeaderRow && R <= signatureNameRow;
                    if (!isInfoRow && !isSignatureRow) {
                        worksheet[addr].s.alignment = { horizontal: 'center', vertical: 'center', wrapText: true };
                    }
                }

                // ===== Căn lề theo yêu cầu =====
                // Cột B từ "CÔNG VIỆC THÁNG" đến "Chấp hành nội quy, quy định của TCT": căn trái
                if (C === 1 && R >= 6 && R <= partB_3) {
                    worksheet[addr].s.alignment = { horizontal: 'left', vertical: 'center', wrapText: true };
                }
                // Giá trị cột M của PHỐI HỢP / Tổng điểm đề xuất / Tổng điểm sau điều chỉnh / Xếp loại: căn phải
                if (C === 12 && (R === partBStart || R === summaryTotalRow || R === summaryFinalRow || R === summaryGradeRow)) {
                    worksheet[addr].s.alignment = { horizontal: 'right', vertical: 'center', wrapText: true };
                }
            }
        }
        
        // Set row heights for remaining data rows
        const currentRows = worksheet['!rows'] || [];
        const dataStartRow = HEADER_ROWS;
        const totalRows = range.e.r + 1;
        for (let R = dataStartRow; R < totalRows; R++) {
            if (!currentRows[R]) {
                currentRows[R] = { hpt: 31.5 };
            }
        }

        // Ước lượng chiều cao theo nội dung cột D (Kết quả dự kiến) - thay cho AutoFit
        const dColWidth = worksheet['!cols'][3].wch;          // độ rộng cột D
        const charsPerLine = Math.floor(dColWidth * 0.9);     // hệ số 0.9 vì xuống dòng theo từ
        const LINE_HEIGHT = 16;                               // pt mỗi dòng (font 12)
        const estimateLines = (text) =>
            String(text || '')
                .split('\n')
                .reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / charsPerLine)), 0);

        dataRows.forEach((d, i) => {
            const R = dataStartRow + i;
            const lines = estimateLines(d.row[3]); // cột D = index 3
            currentRows[R] = { hpt: Math.max(31.5, lines * LINE_HEIGHT + 6) };
        });

        // Thu hẹp 3 dòng trống giữa "NGƯỜI LẬP" và tên người lập
        for (let R = signatureHeaderRow + 1; R <= signatureHeaderRow + 3; R++) {
            currentRows[R] = { hpt: 15 };
        }

        // ===== Chiều cao các dòng từ Part II trở xuống, theo số dòng chữ ở cột B =====
        // - Chữ 1 dòng  -> hẹp lại 3px (= 2.25pt) so với mặc định 31.5pt
        // - Chữ >= 2 dòng -> giãn theo số dòng (cùng cách tính với cột D ở Part I)
        const DEFAULT_ROW_HPT = 31.5;
        const ONE_LINE_HPT = DEFAULT_ROW_HPT - 3 * 0.75; // 3px = 2.25pt
        const B_LINE_HEIGHT = 17;                        // pt mỗi dòng (font 13 đậm)
        const countWrappedLines = (text, maxChars) => {
            let total = 0;
            String(text || '').split('\n').forEach(part => {
                let lineLen = 0, lines = 1;
                part.split(/\s+/).filter(Boolean).forEach(word => {
                    if (lineLen === 0) lineLen = word.length;
                    else if (lineLen + 1 + word.length <= maxChars) lineLen += 1 + word.length;
                    else { lines++; lineLen = word.length; }
                });
                total += lines;
            });
            return Math.max(1, total);
        };
        for (let R = partIIStart; R < aoa.length; R++) {
            const bText = aoa[R][1];
            const aText = typeof aoa[R][0] === 'string' ? aoa[R][0] : '';
            const text = bText || aText;
            if (!text) continue; // dòng trống / dòng cách: giữ nguyên chiều cao đã đặt
            // Dòng tổng điểm/xếp loại: chữ nằm ở A và merge A:B -> rộng hơn
            const colWidth = bText
                ? worksheet['!cols'][1].wch
                : worksheet['!cols'][0].wch + worksheet['!cols'][1].wch;
            const lines = countWrappedLines(text, Math.floor(colWidth * 0.85));
            currentRows[R] = { hpt: lines === 1 ? ONE_LINE_HPT : lines * B_LINE_HEIGHT + 6 };
        }

        worksheet['!rows'] = currentRows;
        

        return { worksheet, sheetName, reportMonth, reportYear, userName };
    }

    async function writeReportWorkbook(workbook, reportCount) {
        const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
        const zip = await JSZip.loadAsync(buffer);
        const positionCell = /(<c\b[^>]*\br="A2"[^>]*?)\s+t="str"([^>]*>)<v>([^<]*)<\/v><\/c>/;
        const font = `<rFont val="Times New Roman"/><sz val="${FONT_SIZE}"/>`;
        const richText = `<is><r><rPr>${font}</rPr><t xml:space="preserve">${positionLabel}</t></r>` +
            `<r><rPr><rFont val="Times New Roman"/><b/><sz val="${FONT_SIZE}"/></rPr><t>${positionTitle}</t></r></is>`;

        // xlsx-js-style ghi giá trị ô dưới dạng chuỗi thường. Thêm định dạng từng đoạn vào XML sau khi xuất.
        for (let index = 1; index <= reportCount; index++) {
            const path = `xl/worksheets/sheet${index}.xml`;
            const xml = await zip.file(path).async('string');
            const updated = xml.replace(positionCell, (cell, start, end, value) => {
                if (value !== positionLabel + positionTitle) return cell;
                return `${start} t="inlineStr"${end}${richText}</c>`;
            });
            if (updated === xml) throw new Error('Không định dạng được ô chức vụ trong file Excel.');
            zip.file(path, updated);
        }
        return zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
    }

    exportBtn.addEventListener('click', async () => {
        const wantKpi = kpiCheck.checked;       // chốt trạng thái lúc bấm xuất
        const wantGnv = giaoNvCheck.checked;
        if (!wantKpi && !wantGnv) {
            showStatus('Hãy tích chọn ít nhất 1 loại báo cáo (KPI / Giao NV)!', 'error');
            return;
        }

        setLoading(true);
        const monthRange = getMonthRange();
        showStatus(`Đang lấy data từ Jira (${String(monthRange.targetMonth + 1).padStart(2, '0')}/${monthRange.targetYear})...`, 'info');

        try {
            const domain = 'jira.vietnampost.vn';

            // Bước 1: Quét hệ thống để tìm chính xác ID của Epic Link và Target End
            showStatus('Đang quét field schema...', 'info');
            const fieldRes = await fetch(`https://${domain}/rest/api/2/field`, { credentials: 'include' });
            if (!fieldRes.ok) throw new Error('Không thể lấy field schema từ Jira!');
            const fieldsSchema = await fieldRes.json();

            const epicLinkField = fieldsSchema.find(f => f.name === 'Epic Link' || f.name === 'Epic');
            const epicFieldId = epicLinkField ? epicLinkField.id : null;

            const targetEndField = fieldsSchema.find(f => f.name === 'Target end' || f.name === 'Target End');
            const targetEndFieldId = targetEndField ? targetEndField.id : null;

            const targetStartField = fieldsSchema.find(f => f.name === 'Target start' || f.name === 'Target Start');
            const targetStartFieldId = targetStartField ? targetStartField.id : null;

            console.log('Epic Link field ID:', epicFieldId);
            console.log('Target End field ID:', targetEndFieldId);
            console.log('Target Start field ID:', targetStartFieldId);

            // Build danh sách fields cần lấy (chỉ thêm field nào tìm được)
            let fieldsList = 'key,summary,assignee,status,priority,created,updated,timespent,issuetype,project';
            if (epicFieldId) fieldsList += `,${epicFieldId}`;
            if (targetEndFieldId) fieldsList += `,${targetEndFieldId}`;

            // Thứ tự sheet: KPI -> Giao NV -> Ref
            const modes = [];
            if (wantKpi) modes.push(false);
            if (wantGnv) modes.push(true);

            const workbook = XLSX.utils.book_new();
            const exported = []; // các sheet đã xuất: { isGiaoNv, taskCount, reportMonth, reportYear }
            const skipped = [];  // các loại không có task nên bị bỏ qua
            let userName = '';

            for (const isGiaoNv of modes) {
                const label = isGiaoNv ? 'Giao NV' : 'KPI';
                const report = await fetchReportData(isGiaoNv, domain, { fieldsList, epicFieldId, targetEndFieldId }, monthRange);
                if (!report) {
                    skipped.push(label);
                    continue;
                }
                showStatus(`Đang xuất Excel (${label})...`, 'info');
                const sheet = buildReportSheet(isGiaoNv, report.data, report.projectGroups, report.sortedProjectKeys, monthRange);
                XLSX.utils.book_append_sheet(workbook, sheet.worksheet, sheet.sheetName);
                exported.push({ isGiaoNv, taskCount: report.data.issues.length, reportMonth: sheet.reportMonth, reportYear: sheet.reportYear });
                if (!userName) userName = sheet.userName;
            }

            if (exported.length === 0) {
                showStatus(modes.length > 1
                    ? 'Không có task nào để xuất (KPI và Giao NV đều trống)!'
                    : (wantGnv ? 'Không có task Giao NV nào!' : 'Không có task nào trong tháng này!'), 'error');
                return;
            }

            // Sheet Ref luôn nằm cuối cùng
            XLSX.utils.book_append_sheet(workbook, buildRefSheet(), 'Ref');

            // ===== EXPORT =====
            const excelBuffer = await writeReportWorkbook(workbook, exported.length);
            const blob = new Blob([excelBuffer], {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            });
            const blobUrl = URL.createObjectURL(blob);

            // Tên file: KPI_PTPM_T..., GNV_PTPM_T... hoặc KPI_GNV_PTPM_T... (tháng/năm theo sheet đầu tiên)
            const filePrefix = exported.map(e => (e.isGiaoNv ? 'GNV' : 'KPI')).join('_');
            const fileName = `${filePrefix}_PTPM_T${exported[0].reportMonth}_${exported[0].reportYear}_${toPascalCaseNoDiacritics(userName)}.xlsx`;

            try {
                await new Promise((resolve, reject) => {
                    chrome.downloads.download({
                        url: blobUrl,
                        filename: fileName,
                        saveAs: true
                    }, downloadId => {
                        const error = chrome.runtime.lastError;
                        if (error || downloadId === undefined) {
                            reject(new Error('Không tải được file Excel hoặc thao tác lưu đã bị hủy.'));
                            return;
                        }
                        resolve();
                    });
                });
                const summary = exported.map(e => `${e.isGiaoNv ? 'Giao NV' : 'KPI'}: ${e.taskCount} task`).join(', ');
                const skippedNote = skipped.length ? ` (bỏ qua ${skipped.join(', ')} vì không có task)` : '';
                showStatus(`✅ Đã bắt đầu tải Excel (${summary})${skippedNote}.`, 'success');
            } finally {
                URL.revokeObjectURL(blobUrl);
            }

        } catch (error) {
            console.error(error);
            showStatus(error.message || 'Có lỗi xảy ra!', 'error');
        } finally {
            setLoading(false);
        }
    });
});
