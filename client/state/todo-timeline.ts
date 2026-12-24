export interface TodoTask {
  text: string;
  completed?: boolean;
  id?: string;
  status?: string;
  activeForm?: string;
}

export function todoTaskStatus(task: TodoTask): "completed" | "in_progress" | "pending" {
  if (task.completed === true || task.status === "completed") return "completed";
  return task.status === "in_progress" ? "in_progress" : "pending";
}
