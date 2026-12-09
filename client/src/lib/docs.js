export const VERIF_DOCS = {
  rna_receipt: { label: 'Récépissé de déclaration en préfecture', hint: 'Reçu à la création ou à la dernière modification de l’association' },
  jo_publication: { label: 'Parution au Journal officiel (JOAFE)', hint: 'Téléchargeable gratuitement sur journal-officiel.gouv.fr' },
  statutes: { label: 'Statuts signés', hint: 'Avec le nom du président actuel' },
  board_minutes: { label: 'PV d’assemblée générale', hint: 'Le dernier PV qui désigne le bureau' },
  president_id: { label: "Pièce d'identité du président", hint: 'Carte d’identité, passeport ou titre de séjour, recto verso' },
  other: { label: 'Autre justificatif', hint: 'Affiliation fédérale, attestation…' }
};

export const VERIF_GROUPS = [
  { key: 'exist', title: 'Preuve que l’association existe', types: ['rna_receipt', 'jo_publication'], need: 'Un des deux' },
  { key: 'mandate', title: 'Preuve que tu en es le responsable', types: ['statutes', 'board_minutes'], need: 'Un des deux' },
  { key: 'id', title: 'Identité du président', types: ['president_id'], need: 'Obligatoire' },
  { key: 'other', title: 'Autres (optionnel)', types: ['other'], need: 'Optionnel' }
];

export const VERIF_STATUS = {
  draft: { label: 'À compléter', cls: '' },
  submitted: { label: 'En cours de vérification', cls: 'warn' },
  approved: { label: 'Club vérifié', cls: 'ok' },
  rejected: { label: 'Dossier refusé', cls: 'bad' }
};

export const DOC_TYPES = {
  medical_certificate: 'Certificat médical',
  health_questionnaire: 'Questionnaire de santé',
  license: 'Licence',
  parental_authorization: 'Autorisation parentale',
  id_photo: "Photo d'identité",
  other: 'Autre document'
};

export const DOC_STATUS = {
  pending: { label: 'À valider', cls: 'warn' },
  valid: { label: 'Validé', cls: 'ok' },
  rejected: { label: 'Refusé', cls: 'bad' }
};

export const sizeFr = (b) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} Mo` : `${Math.max(1, Math.round(b / 1024))} Ko`);
