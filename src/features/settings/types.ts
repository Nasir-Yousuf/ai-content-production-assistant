export interface EnvironmentCheckItem {
  id: string;
  label: string;
  envVar: string;
  configured: boolean;
  description: string;
  detail?: string;
}
