import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db.js';
import { wrap, parse, HttpError } from '../lib/http.js';
import { requireAuth, requireClubRole } from '../middleware/auth.js';
import { notify, usersForMembers } from '../lib/notify.js';

const router = Router({ mergeParams: true });
router.use(requireAuth);

const METHODS = ['cash', 'check', 'transfer', 'card', 'helloasso', 'passsport', 'other'];
const METHOD_LABELS = { cash: 'Espèces', check: 'Chèque', transfer: 'Virement', card: 'Carte', helloasso: 'HelloAsso', passsport: "Pass'Sport", other: 'Autre' };
const cents = z.number().int().min(0).max(10_000_00, 'Montant trop élevé');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide');

async function currentSeason(clubId) {
  const { rows: [s] } = await query('SELECT id, label FROM seasons WHERE club_id = $1 AND is_current', [clubId]);
  if (!s) throw new HttpError(400, 'Aucune saison en cours');
  return s;
}

// Recalcule le statut à partir des paiements (une exonération reste une exonération)
async function refreshStatus(c, membershipId) {
  await c.query(
    `UPDATE memberships m SET status = CASE
        WHEN m.status = 'waived' THEN 'waived'
        WHEN p.total >= m.amount_cents THEN 'paid'
        WHEN p.total > 0 THEN 'partial'
        ELSE 'unpaid' END
       FROM (SELECT COALESCE(sum(amount_cents), 0)::int AS total FROM payments WHERE membership_id = $1) p
      WHERE m.id = $1`,
    [membershipId]
  );
}

const LIST_SQL = `
  SELECT ms.id, ms.member_id, ms.amount_cents, ms.status, ms.due_on,
         COALESCE(p.paid, 0)::int AS paid_cents, p.last_paid_on,
         m.first_name, m.last_name, m.birth_date,
         COALESCE((SELECT json_agg(json_build_object('id', t.id, 'name', t.name, 'color', t.color) ORDER BY t.name)
                     FROM team_members tm JOIN teams t ON t.id = tm.team_id WHERE tm.member_id = m.id), '[]') AS teams,
         (SELECT count(*)::int FROM guardians g WHERE g.member_id = m.id) + (m.user_id IS NOT NULL)::int AS contacts
    FROM memberships ms
    JOIN members m ON m.id = ms.member_id
    LEFT JOIN (SELECT membership_id, sum(amount_cents) AS paid, max(paid_on) AS last_paid_on FROM payments GROUP BY membership_id) p
           ON p.membership_id = ms.id`;

// Tableau du trésorier (saison courante)
router.get('/', requireClubRole('admin'), wrap(async (req, res) => {
  const season = await currentSeason(req.clubId);
  const status = ['unpaid', 'partial', 'paid', 'waived', 'late'].includes(req.query.status) ? req.query.status : null;
  const teamId = Number(req.query.team) || null;

  const { rows } = await query(
    `${LIST_SQL}
      WHERE ms.season_id = $1 AND NOT m.archived
        AND ($2::text IS NULL
             OR ($2 = 'late' AND ms.status IN ('unpaid','partial') AND ms.due_on < current_date)
             OR ms.status = $2)
        AND ($3::int IS NULL OR EXISTS (SELECT 1 FROM team_members x WHERE x.member_id = m.id AND x.team_id = $3))
      ORDER BY CASE ms.status WHEN 'unpaid' THEN 1 WHEN 'partial' THEN 2 WHEN 'paid' THEN 3 ELSE 4 END, m.last_name, m.first_name`,
    [season.id, status, teamId]
  );

  const { rows: [sum] } = await query(
    `SELECT
        COALESCE(sum(ms.amount_cents) FILTER (WHERE ms.status <> 'waived'), 0)::int AS expected_cents,
        COALESCE((SELECT sum(p.amount_cents) FROM payments p JOIN memberships x ON x.id = p.membership_id WHERE x.season_id = $1), 0)::int AS collected_cents,
        count(*) FILTER (WHERE ms.status = 'paid')::int AS paid,
        count(*) FILTER (WHERE ms.status = 'partial')::int AS partial,
        count(*) FILTER (WHERE ms.status = 'unpaid')::int AS unpaid,
        count(*) FILTER (WHERE ms.status = 'waived')::int AS waived,
        count(*) FILTER (WHERE ms.status IN ('unpaid','partial') AND ms.due_on < current_date)::int AS late,
        (SELECT count(*)::int FROM members mm WHERE mm.club_id = $2 AND NOT mm.archived
           AND NOT EXISTS (SELECT 1 FROM memberships y WHERE y.member_id = mm.id AND y.season_id = $1)) AS without
       FROM memberships ms JOIN members m ON m.id = ms.member_id
      WHERE ms.season_id = $1 AND NOT m.archived`,
    [season.id, req.clubId]
  );

  const { rows: byMethod } = await query(
    `SELECT p.method, sum(p.amount_cents)::int AS cents, count(*)::int AS n
       FROM payments p JOIN memberships x ON x.id = p.membership_id
      WHERE x.season_id = $1 GROUP BY p.method ORDER BY cents DESC`,
    [season.id]
  );

  res.json({ season, memberships: rows, summary: { ...sum, by_method: byMethod } });
}));

// Créer les cotisations en masse (tout le club ou une équipe), sans doublon
router.post('/bulk', requireClubRole('admin'), wrap(async (req, res) => {
  const d = parse(z.object({
    amount_cents: cents,
    team_id: z.number().int().nullable().optional(),
    due_on: date.nullable().optional(),
    update_existing: z.boolean().optional()
  }), req.body);
  const season = await currentSeason(req.clubId);
  if (d.team_id) {
    const t = await query('SELECT 1 FROM teams WHERE id = $1 AND club_id = $2', [d.team_id, req.clubId]);
    if (!t.rowCount) throw new HttpError(400, 'Équipe invalide');
  }

  const result = await tx(async (c) => {
    const { rows: targets } = await c.query(
      `SELECT m.id FROM members m
        WHERE m.club_id = $1 AND NOT m.archived
          AND ($2::int IS NULL OR EXISTS (SELECT 1 FROM team_members tm WHERE tm.member_id = m.id AND tm.team_id = $2 AND tm.role = 'player'))`,
      [req.clubId, d.team_id ?? null]
    );
    let created = 0;
    let updated = 0;
    for (const { id } of targets) {
      const ins = await c.query(
        `INSERT INTO memberships (club_id, season_id, member_id, amount_cents, due_on)
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT (season_id, member_id) DO NOTHING RETURNING id`,
        [req.clubId, season.id, id, d.amount_cents, d.due_on ?? null]
      );
      if (ins.rowCount) { created++; await refreshStatus(c, ins.rows[0].id); continue; }
      if (d.update_existing) {
        const up = await c.query(
          `UPDATE memberships SET amount_cents = $3, due_on = COALESCE($4, due_on)
            WHERE season_id = $1 AND member_id = $2 RETURNING id`,
          [season.id, id, d.amount_cents, d.due_on ?? null]
        );
        if (up.rowCount) { updated++; await refreshStatus(c, up.rows[0].id); }
      }
    }
    return { created, updated, targeted: targets.length };
  });
  res.status(201).json(result);
}));

// Cotisations de mes fiches (membre / parent)
router.get('/mine', requireClubRole('member'), wrap(async (req, res) => {
  const season = await currentSeason(req.clubId);
  const { rows } = await query(
    `${LIST_SQL}
      WHERE ms.season_id = $1 AND NOT m.archived
        AND (m.user_id = $2 OR EXISTS (SELECT 1 FROM guardians g WHERE g.member_id = m.id AND g.user_id = $2))
      ORDER BY m.first_name`,
    [season.id, req.userId]
  );
  res.json({ season, memberships: rows });
}));

// Export CSV (trésorier)
router.get('/export.csv', requireClubRole('admin'), wrap(async (req, res) => {
  const season = await currentSeason(req.clubId);
  const { rows } = await query(
    `SELECT m.last_name, m.first_name, m.license_no,
            (SELECT string_agg(t.name, ' / ' ORDER BY t.name) FROM team_members tm JOIN teams t ON t.id = tm.team_id WHERE tm.member_id = m.id) AS teams,
            ms.amount_cents, COALESCE((SELECT sum(amount_cents) FROM payments p WHERE p.membership_id = ms.id), 0)::int AS paid_cents,
            ms.status, ms.due_on,
            (SELECT string_agg(p.paid_on || ' ' || p.method || ' ' || to_char(p.amount_cents / 100.0, 'FM999990.00'), ' | ' ORDER BY p.paid_on)
               FROM payments p WHERE p.membership_id = ms.id) AS payments
       FROM memberships ms JOIN members m ON m.id = ms.member_id
      WHERE ms.season_id = $1 AND NOT m.archived
      ORDER BY m.last_name, m.first_name`,
    [season.id]
  );
  const STATUS = { unpaid: 'Non payé', partial: 'Partiel', paid: 'Payé', waived: 'Exonéré' };
  const euro = (c) => (c / 100).toFixed(2).replace('.', ',');
  const esc = (v) => {
    const s = String(v ?? '');
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ['Nom', 'Prénom', 'Licence', 'Équipes', 'Montant', 'Payé', 'Reste', 'Statut', 'Échéance', 'Paiements'];
  const lines = rows.map((r) => [
    r.last_name, r.first_name, r.license_no, r.teams, euro(r.amount_cents), euro(r.paid_cents),
    euro(r.status === 'waived' ? 0 : Math.max(0, r.amount_cents - r.paid_cents)), STATUS[r.status], r.due_on,
    (r.payments ?? '').replace(/\b(cash|check|transfer|card|helloasso|passsport|other)\b/g, (m) => METHOD_LABELS[m])
  ].map(esc).join(';'));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="cotisations-${season.label}.csv"`);
  res.send('﻿' + [head.join(';'), ...lines].join('\n')); // BOM pour Excel
}));

// Détail : bureau, ou le membre / parent concerné
router.get('/:id', requireClubRole('member'), wrap(async (req, res) => {
  const { rows: [ms] } = await query(`${LIST_SQL} WHERE ms.id = $1 AND ms.club_id = $2`, [req.params.id, req.clubId]);
  if (!ms) throw new HttpError(404, 'Cotisation introuvable');
  if (req.clubRole !== 'admin') {
    const own = await query(
      `SELECT 1 FROM members m WHERE m.id = $1 AND (m.user_id = $2 OR EXISTS (SELECT 1 FROM guardians g WHERE g.member_id = m.id AND g.user_id = $2))`,
      [ms.member_id, req.userId]
    );
    if (!own.rowCount) throw new HttpError(404, 'Cotisation introuvable');
  }
  const { rows: payments } = await query(
    `SELECT p.id, p.amount_cents, p.method, p.reference, p.paid_on, u.first_name AS recorded_by_name
       FROM payments p LEFT JOIN users u ON u.id = p.recorded_by
      WHERE p.membership_id = $1 ORDER BY p.paid_on DESC, p.id DESC`,
    [ms.id]
  );
  const { rows: contacts } = await query(
    `SELECT u.first_name, u.last_name, u.email, u.phone, 'parent' AS relation FROM guardians g JOIN users u ON u.id = g.user_id WHERE g.member_id = $1
     UNION ALL
     SELECT u.first_name, u.last_name, u.email, u.phone, 'self' FROM members m JOIN users u ON u.id = m.user_id WHERE m.id = $1`,
    [ms.member_id]
  );
  res.json({ membership: ms, payments, contacts: req.clubRole === 'admin' ? contacts : [] });
}));

router.patch('/:id', requireClubRole('admin'), wrap(async (req, res) => {
  const d = parse(z.object({
    amount_cents: cents.optional(),
    due_on: date.nullable().optional(),
    waived: z.boolean().optional()
  }), req.body);
  await tx(async (c) => {
    const { rows: [ms] } = await c.query('SELECT id FROM memberships WHERE id = $1 AND club_id = $2 FOR UPDATE', [req.params.id, req.clubId]);
    if (!ms) throw new HttpError(404, 'Cotisation introuvable');
    if (d.amount_cents !== undefined) await c.query('UPDATE memberships SET amount_cents = $2 WHERE id = $1', [ms.id, d.amount_cents]);
    if ('due_on' in d) await c.query('UPDATE memberships SET due_on = $2 WHERE id = $1', [ms.id, d.due_on]);
    if (d.waived === true) await c.query(`UPDATE memberships SET status = 'waived' WHERE id = $1`, [ms.id]);
    if (d.waived === false) await c.query(`UPDATE memberships SET status = 'unpaid' WHERE id = $1`, [ms.id]);
    await refreshStatus(c, ms.id);
  });
  res.json({ ok: true });
}));

router.delete('/:id', requireClubRole('admin'), wrap(async (req, res) => {
  const r = await query('DELETE FROM memberships WHERE id = $1 AND club_id = $2', [req.params.id, req.clubId]);
  if (!r.rowCount) throw new HttpError(404, 'Cotisation introuvable');
  res.json({ ok: true });
}));

// Relance dans l'appli (notification + push)
router.post('/:id/remind', requireClubRole('admin'), wrap(async (req, res) => {
  const { rows: [ms] } = await query(`${LIST_SQL} WHERE ms.id = $1 AND ms.club_id = $2`, [req.params.id, req.clubId]);
  if (!ms) throw new HttpError(404, 'Cotisation introuvable');
  const left = ms.status === 'waived' ? 0 : ms.amount_cents - ms.paid_cents;
  if (left <= 0) throw new HttpError(400, 'Cotisation déjà réglée');
  const users = await usersForMembers([ms.member_id]);
  if (!users.length) throw new HttpError(400, 'Aucun compte connecté pour ce membre : invite la famille ou relance par WhatsApp');
  const euro = (c) => (c / 100).toFixed(2).replace('.', ',').replace(',00', '') + ' €';
  const due = ms.due_on ? ` avant le ${new Date(`${ms.due_on}T12:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}` : '';
  const n = await notify(users, {
    clubId: req.clubId, type: 'payment_reminder', title: `💶 Cotisation de ${ms.first_name}`,
    body: `Il reste ${euro(left)} à régler${due}. Merci !`, url: '/'
  });
  res.json({ ok: true, notified: n });
}));

// Enregistrer un paiement
router.post('/:id/payments', requireClubRole('admin'), wrap(async (req, res) => {
  const d = parse(z.object({
    amount_cents: z.number().int().min(1, 'Montant invalide').max(10_000_00),
    method: z.enum(METHODS, { errorMap: () => ({ message: 'Moyen de paiement invalide' }) }),
    reference: z.string().trim().max(80).optional().or(z.literal('')).transform((v) => v || null),
    paid_on: date.optional()
  }), req.body);

  const payment = await tx(async (c) => {
    const { rows: [ms] } = await c.query(
      `SELECT ms.id, ms.amount_cents, ms.status, COALESCE((SELECT sum(amount_cents) FROM payments WHERE membership_id = ms.id), 0)::int AS paid
         FROM memberships ms WHERE ms.id = $1 AND ms.club_id = $2 FOR UPDATE`,
      [req.params.id, req.clubId]
    );
    if (!ms) throw new HttpError(404, 'Cotisation introuvable');
    if (ms.status === 'waived') throw new HttpError(400, 'Cotisation exonérée');
    const remaining = ms.amount_cents - ms.paid;
    if (d.amount_cents > remaining) {
      throw new HttpError(400, remaining > 0 ? `Le montant dépasse le reste à payer (${(remaining / 100).toFixed(2).replace('.', ',')} €)` : 'Cotisation déjà réglée');
    }
    const { rows: [p] } = await c.query(
      `INSERT INTO payments (membership_id, amount_cents, method, reference, paid_on, recorded_by)
       VALUES ($1,$2,$3,$4, COALESCE($5::date, current_date), $6) RETURNING *`,
      [ms.id, d.amount_cents, d.method, d.reference, d.paid_on ?? null, req.userId]
    );
    await refreshStatus(c, ms.id);
    return p;
  });
  res.status(201).json({ payment });
}));

router.delete('/:id/payments/:paymentId', requireClubRole('admin'), wrap(async (req, res) => {
  await tx(async (c) => {
    const r = await c.query(
      `DELETE FROM payments p USING memberships ms
        WHERE p.id = $1 AND p.membership_id = ms.id AND ms.id = $2 AND ms.club_id = $3`,
      [req.params.paymentId, req.params.id, req.clubId]
    );
    if (!r.rowCount) throw new HttpError(404, 'Paiement introuvable');
    await refreshStatus(c, Number(req.params.id));
  });
  res.json({ ok: true });
}));

export default router;
