/**
 * BCW Shared Data Layer (Single Source of Truth)
 * ไฟล์สคริปต์กลางสำหรับซิงก์ข้อมูลระหว่างหน้าจอ:
 * - clinic.html (ห้องพยาบาล)
 * - teacher.html (ครูผู้สอน / ครูที่ปรึกษา)
 * - parent.html (ผู้ปกครอง)
 * - student.html (นักเรียน)
 *
 * อ้างอิงโครงสร้างตารางและ Enum จริงในฐานข้อมูล Supabase ของโรงเรียนบ้านฉางกาญจนกุลวิทยา
 */
(function (global) {
  'use strict';

  const DEFAULT_SUPABASE_URL = 'https://qznlkykshvthqkgbtxrm.supabase.co';
  const DEFAULT_SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF6bmxreWtzaHZ0aHFrZ2J0eHJtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzUwMTY1MDQsImV4cCI6MjA5MDU5MjUwNH0.u-9v1e3y9q152W2gA9D9C2-s9X3hQ8t9q-1V9A7H4kY';

  function getClient(customClient) {
    if (customClient) return customClient;
    if (global.supabaseClient) return global.supabaseClient;
    if (global.sb) return global.sb;
    if (global.supabase && typeof global.supabase.createClient === 'function') {
      global.supabaseClient = global.supabase.createClient(DEFAULT_SUPABASE_URL, DEFAULT_SUPABASE_ANON_KEY);
      return global.supabaseClient;
    }
    throw new Error('BCWSharedData: ไม่พบ Supabase Client กรุณาโหลด @supabase/supabase-js ก่อนไฟล์นี้');
  }

  // =========================================================================
  // 1. Utility & Date Helpers (ใช้โซนเวลา Asia/Bangkok เป็นมาตรฐานเดียวกัน)
  // =========================================================================
  function getBangkokDateStr(dateInput = new Date()) {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Bangkok',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(d);
    const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
    return `${map.year}-${map.month}-${map.day}`;
  }

  function getBangkokRangeISO(dateStr = getBangkokDateStr()) {
    return {
      startISO: `${dateStr}T00:00:00+07:00`,
      endISO: `${dateStr}T23:59:59.999+07:00`
    };
  }

  function normalizeClass(cls) {
    if (!cls) return '';
    return String(cls).replace(/^ห้อง\s*/i, '').replace(/\s+/g, '').trim();
  }

  function isSameClass(clsA, clsB) {
    const a = normalizeClass(clsA);
    const b = normalizeClass(clsB);
    return a !== '' && a === b;
  }

  function formatFullName(student) {
    if (!student) return '-';
    const prefix = student.prefix || '';
    const first = student.first_name || '';
    const last = student.last_name || '';
    return `${prefix}${first} ${last}`.trim() || student.student_name || '-';
  }

  // =========================================================================
  // 2. ข้อมูลนักเรียน (Students)
  // =========================================================================
  async function getStudentById(studentId, client) {
    const sb = getClient(client);
    const sid = String(studentId || '').trim();
    if (!sid) return null;

    const { data, error } = await sb
      .from('students')
      .select('*')
      .or(`student_id.eq.${sid},student_code.eq.${sid}`)
      .limit(1)
      .maybeSingle();

    if (error) throw error;
    return data;
  }

  async function getStudentsByClass(classroom, client) {
    const sb = getClient(client);
    const norm = normalizeClass(classroom);
    if (!norm) return [];

    const { data, error } = await sb
      .from('students')
      .select('*')
      .order('student_no', { ascending: true });

    if (error) throw error;
    return (data || []).filter(s => isSameClass(s.classroom || s.class_name, norm));
  }

  // =========================================================================
  // 3. ข้อมูลห้องพยาบาล (Clinic Records)
  // สถานะมาตรฐาน: 'resting' | 'returned' | 'sent_home'
  // =========================================================================
  async function getActiveClinicRecords(options = {}, client) {
    const sb = getClient(client);
    const dateStr = options.date || getBangkokDateStr();
    const { startISO, endISO } = getBangkokRangeISO(dateStr);

    const { data, error } = await sb
      .from('clinic_records')
      .select('*')
      .in('status', ['resting', 'in_clinic', 'RESTING'])
      .gte('created_at', startISO)
      .lte('created_at', endISO)
      .order('created_at', { ascending: false });

    if (error) throw error;
    let rows = data || [];
    if (options.classroom) {
      rows = rows.filter(r => isSameClass(r.classroom || r.class_name, options.classroom));
    }
    return rows;
  }

  async function getStudentClinicHistory(studentId, limit = 20, client) {
    const sb = getClient(client);
    const sid = String(studentId || '').trim();
    const { data, error } = await sb
      .from('clinic_records')
      .select('*')
      .or(`student_id.eq.${sid},student_code.eq.${sid}`)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) throw error;
    return data || [];
  }

  async function createClinicRecord(payload, client) {
    const sb = getClient(client);
    const nowISO = new Date().toISOString();
    const dateStr = payload.date || getBangkokDateStr();
    const cleanClass = normalizeClass(payload.classroom || payload.class_name);

    const record = {
      student_id: String(payload.student_id).trim(),
      student_code: String(payload.student_code || payload.student_id).trim(),
      student_name: payload.student_name || '',
      classroom: cleanClass,
      class_name: cleanClass,
      case_type: payload.case_type || 'illness',
      symptom: payload.symptom || '',
      treatment: payload.treatment || '',
      status: payload.status || 'resting',
      recorded_by: payload.recorded_by || 'เจ้าหน้าที่ห้องพยาบาล',
      check_in: payload.check_in || nowISO,
      date: dateStr
    };

    const { data, error } = await sb
      .from('clinic_records')
      .insert([record])
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  async function dischargeClinicRecord(recordId, status = 'returned', treatmentNote = null, client) {
    const sb = getClient(client);
    const updateData = {
      status: status, // 'returned' หรือ 'sent_home'
      check_out: new Date().toISOString()
    };
    if (treatmentNote !== null && treatmentNote !== undefined) {
      updateData.treatment = treatmentNote;
    }

    const { data, error } = await sb
      .from('clinic_records')
      .update(updateData)
      .eq('id', recordId)
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  // =========================================================================
  // 4. การเช็กชื่อและสถิติเวลาเรียน (Attendance Logs)
  // ค่า Enum มาตรฐาน: 'present' | 'late' | 'leave' | 'absent' | 'truant'
  // =========================================================================
  function normalizeAttendanceStatus(rawStatus) {
    const s = String(rawStatus || '').trim().toLowerCase();
    if (['present', 'มา', 'มาเรียน'].includes(s)) return 'present';
    if (['late', 'สาย', 'มาสาย'].includes(s)) return 'late';
    if (['leave', 'ลา', 'ลาป่วย', 'ลากิจ'].includes(s)) return 'leave';
    if (['truant', 'หนี', 'หนีเรียน', 'escape'].includes(s)) return 'truant';
    if (['absent', 'ขาด', 'ขาดเรียน'].includes(s)) return 'absent';
    return s;
  }

  async function getStudentAttendanceSummary(studentId, options = {}, client) {
    const sb = getClient(client);
    const sid = String(studentId || '').trim();

    let query = sb
      .from('attendance_logs')
      .select('*')
      .eq('student_id', sid)
      .order('date', { ascending: false })
      .order('period_no', { ascending: true });

    if (options.dateFrom) query = query.gte('date', options.dateFrom);
    if (options.dateTo) query = query.lte('date', options.dateTo);

    const { data, error } = await query;
    if (error) throw error;

    const logs = data || [];
    const counts = { present: 0, late: 0, leave: 0, absent: 0, truant: 0, total: 0 };

    logs.forEach(row => {
      const st = normalizeAttendanceStatus(row.status);
      if (st in counts) {
        counts[st] += 1;
        counts.total += 1;
      }
    });

    // คำนวณร้อยละเวลาเรียน (มา + สาย นับเป็นเข้าเรียน; ลา/ขาด/หนี หักตามเกณฑ์)
    const attended = counts.present + counts.late;
    const examPercent = counts.total > 0
      ? Number(((attended / counts.total) * 100).toFixed(1))
      : 100.0;

    return {
      logs,
      counts,
      examPercent,
      isEligibleForExam: examPercent >= 80
    };
  }

  async function submitParentLeaveRequest(payload, client) {
    const sb = getClient(client);
    const dateStr = payload.date || getBangkokDateStr();
    const cleanClass = normalizeClass(payload.classroom);
    const periods = Array.isArray(payload.periods) && payload.periods.length > 0
      ? payload.periods
      : [1, 2, 3, 4, 5, 6, 7, 8];

    const rows = periods.map(p => ({
      student_id: String(payload.student_id).trim(),
      classroom: cleanClass,
      date: dateStr,
      period_no: Number(p),
      status: 'leave',
      method: 'parent_leave_request',
      subject_name: payload.leave_type || 'ลาป่วย/ลากิจ',
      location: payload.reason || '',
      recorded_by: payload.parent_name || 'ผู้ปกครอง',
      recorded_at: new Date().toISOString()
    }));

    const { data, error } = await sb
      .from('attendance_logs')
      .insert(rows)
      .select();

    if (error) throw error;
    return data;
  }

  // =========================================================================
  // 5. คะแนนความประพฤติ (Behavior Score & Logs)
  // =========================================================================
  async function getStudentBehaviorSummary(studentId, studentRow = null, client) {
    const sb = getClient(client);
    const sid = String(studentId || '').trim();

    const student = studentRow || await getStudentById(sid, sb);
    const { data: logs, error } = await sb
      .from('behavior_logs')
      .select('*')
      .eq('student_id', sid)
      .order('created_at', { ascending: false });

    if (error) throw error;
    const history = logs || [];

    // ยึดค่า behavior_score จากตาราง students เป็นหลัก หากเป็น null จึงคำนวณจาก logs
    let currentScore = 100;
    if (student && student.behavior_score !== null && student.behavior_score !== undefined && !isNaN(Number(student.behavior_score))) {
      currentScore = Number(student.behavior_score);
    } else {
      currentScore = history.reduce((acc, item) => {
        const pts = Math.abs(Number(item.points ?? item.score ?? 0));
        return item.type === 'add' ? acc + pts : acc - pts;
      }, 100);
    }

    return {
      score: Math.max(0, Math.min(100, currentScore)),
      logs: history
    };
  }

  async function recordBehaviorLog(payload, client) {
    const sb = getClient(client);
    const sid = String(payload.student_id).trim();
    const type = payload.type === 'add' ? 'add' : 'deduct';
    const pts = Math.abs(Number(payload.points ?? payload.score ?? 0));
    const dateStr = payload.date || getBangkokDateStr();

    const student = await getStudentById(sid, sb);
    const currentScore = (student && student.behavior_score !== null && student.behavior_score !== undefined)
      ? Number(student.behavior_score)
      : 100;
    const nextScore = Math.max(0, Math.min(100, type === 'add' ? currentScore + pts : currentScore - pts));

    const logEntry = {
      student_id: sid,
      student_name: payload.student_name || formatFullName(student),
      classroom: normalizeClass(payload.classroom || student?.classroom),
      type: type,
      points: pts,
      score: type === 'add' ? pts : -pts,
      reason: payload.reason || '',
      note: payload.note || payload.reason || '',
      recorder_name: payload.recorder_name || 'คุณครู',
      created_by: payload.recorder_name || 'คุณครู',
      remaining_score: nextScore,
      date: dateStr
    };

    const { data: inserted, error: insertErr } = await sb
      .from('behavior_logs')
      .insert([logEntry])
      .select()
      .single();

    if (insertErr) throw insertErr;

    // อัปเดตคะแนนล่าสุดกลับไปที่ตาราง students ทันทีเพื่อให้ทุกหน้าตรงกัน 100%
    if (student) {
      await sb
        .from('students')
        .update({ behavior_score: nextScore, updated_at: new Date().toISOString() })
        .eq('student_id', sid);
    }

    return { log: inserted, newScore: nextScore };
  }

  // =========================================================================
  // 6. ระบบขออนุญาตออกนอกโรงเรียน (Gate Pass Logs)
  // รองรับ approved_by_name (text) และ approved_by (uuid หรือ null)
  // =========================================================================
  async function getGatePassLogs(options = {}, client) {
    const sb = getClient(client);
    let query = sb
      .from('gate_pass_logs')
      .select('*')
      .order('created_at', { ascending: false });

    if (options.studentId) {
      query = query.eq('student_id', String(options.studentId).trim());
    }
    if (options.statuses && Array.isArray(options.statuses) && options.statuses.length > 0) {
      const expanded = options.statuses.flatMap(s => [s.toLowerCase(), s.toUpperCase()]);
      query = query.in('status', [...new Set(expanded)]);
    }
    if (options.date) {
      const { startISO, endISO } = getBangkokRangeISO(options.date);
      query = query.gte('created_at', startISO).lte('created_at', endISO);
    }

    const { data, error } = await query;
    if (error) throw error;

    let rows = data || [];
    if (options.classroom) {
      rows = rows.filter(r => isSameClass(r.classroom, options.classroom));
    }
    return rows;
  }

  async function createGatePassRequest(payload, client) {
    const sb = getClient(client);
    const sid = String(payload.student_id).trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(payload.approved_by || ''));

    const record = {
      student_id: sid,
      student_name: payload.student_name || '',
      classroom: normalizeClass(payload.classroom),
      reason: payload.reason || '',
      exit_time: payload.exit_time || '',
      return_time: payload.return_time || '',
      status: payload.status || 'pending',
      approved_by: isUuid ? payload.approved_by : null,
      approved_by_name: payload.approved_by_name || (!isUuid && payload.approved_by ? String(payload.approved_by) : null)
    };

    const { data, error } = await sb
      .from('gate_pass_logs')
      .insert([record])
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  async function updateGatePassStatus(passId, status, approverInfo = {}, client) {
    const sb = getClient(client);
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(approverInfo.id || ''));

    const updateData = {
      status: status // 'approved' | 'rejected' | 'out' | 'returned'
    };
    if (isUuid) updateData.approved_by = approverInfo.id;
    if (approverInfo.name) updateData.approved_by_name = approverInfo.name;

    const { data, error } = await sb
      .from('gate_pass_logs')
      .update(updateData)
      .eq('id', passId)
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  // =========================================================================
  // 7. การแจ้งเตือนข้ามหน้าจอ (Notifications)
  // =========================================================================
  async function sendNotification(payload, client) {
    const sb = getClient(client);
    const record = {
      target_role: payload.target_role || 'teacher',
      target_teacher_id: payload.target_teacher_id || null,
      target_teacher_name: payload.target_teacher_name || null,
      sender_role: payload.sender_role || 'system',
      title: payload.title || 'แจ้งเตือนระบบ',
      message: payload.message || '',
      classroom: normalizeClass(payload.classroom),
      subject_name: payload.subject_name || null,
      is_read: false
    };

    const { data, error } = await sb
      .from('notifications')
      .insert([record])
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  async function getUnreadNotifications(filters = {}, client) {
    const sb = getClient(client);
    let query = sb
      .from('notifications')
      .select('*')
      .eq('is_read', false)
      .order('created_at', { ascending: false })
      .limit(30);

    if (filters.target_role) query = query.eq('target_role', filters.target_role);

    const { data, error } = await query;
    if (error) throw error;

    let rows = data || [];
    if (filters.teacher_name || filters.classroom) {
      rows = rows.filter(n => {
        const matchTeacher = filters.teacher_name && n.target_teacher_name && n.target_teacher_name.includes(filters.teacher_name);
        const matchClass = filters.classroom && n.classroom && isSameClass(n.classroom, filters.classroom);
        const isBroadcast = !n.target_teacher_name && !n.classroom;
        return matchTeacher || matchClass || isBroadcast;
      });
    }
    return rows;
  }

  async function markNotificationRead(notificationId, client) {
    const sb = getClient(client);
    const { error } = await sb
      .from('notifications')
      .update({ is_read: true })
      .eq('id', notificationId);
    if (error) throw error;
  }

  // =========================================================================
  // 8. Realtime Subscription Helper (อัปเดตข้ามหน้าจอทันทีโดยไม่ต้องรีเฟรช)
  // =========================================================================
  function subscribeRealtime(handlers = {}, client) {
    const sb = getClient(client);
    const channel = sb.channel('bcw-shared-sync-' + Math.random().toString(36).slice(2, 8));

    const tables = ['clinic_records', 'attendance_logs', 'behavior_logs', 'gate_pass_logs', 'notifications'];
    tables.forEach(table => {
      if (typeof handlers[table] === 'function') {
        channel.on(
          'postgres_changes',
          { event: '*', schema: 'public', table: table },
          (payload) => handlers[table](payload)
        );
      }
    });

    channel.subscribe();
    return channel;
  }

  // Export Global API
  global.BCWSharedData = {
    getClient,
    getBangkokDateStr,
    getBangkokRangeISO,
    normalizeClass,
    isSameClass,
    formatFullName,
    getStudentById,
    getStudentsByClass,
    getActiveClinicRecords,
    getStudentClinicHistory,
    createClinicRecord,
    dischargeClinicRecord,
    normalizeAttendanceStatus,
    getStudentAttendanceSummary,
    submitParentLeaveRequest,
    getStudentBehaviorSummary,
    recordBehaviorLog,
    getGatePassLogs,
    createGatePassRequest,
    updateGatePassStatus,
    sendNotification,
    getUnreadNotifications,
    markNotificationRead,
    subscribeRealtime
  };
})(window);
