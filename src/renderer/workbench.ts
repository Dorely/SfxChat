export async function workbench<T = unknown>(name: string, args: unknown): Promise<T> {
  const response = await window.sfx.operation(name, args);
  if (!response.ok) throw new Error(`${response.error?.code}: ${response.error?.message}`);
  return response.result as T;
}

export const message = (e: unknown) => e instanceof Error ? e.message : 'Operation failed.';
export const split = (value: string) => value.split(/[,\n]/).map(s => s.trim()).filter(Boolean);
