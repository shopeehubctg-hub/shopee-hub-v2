export type DashboardUploadMember = {
  role: 'superadmin' | 'manager' | 'customer';
  active: boolean;
  canOpenDashboardUpload: boolean;
};

export function canOpenDashboardUpload(member: DashboardUploadMember) {
  return member.active && (member.role === 'superadmin' ||
    (member.role === 'manager' && member.canOpenDashboardUpload));
}

export type DashboardUploadShortcut = { project: string; href: string };
