import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'keep_alive_signal' })
export class KeepAliveSignal {
    @PrimaryColumn({ type: 'int' })
    id: number;

    @Column({ type: 'int', default: 1 })
    value: number;
}
