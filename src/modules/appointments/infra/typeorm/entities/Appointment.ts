import {
    Entity,
    Column,
    PrimaryGeneratedColumn,
    CreateDateColumn,
    UpdateDateColumn,
    ManyToOne,
    JoinColumn,
    Index,
} from 'typeorm';
import User from '../../../../users/infra/typeorm/entities/User';

export const UNIQUE_PROVIDER_DATE = 'UniqueAppointmentProviderDate';
export const UNIQUE_USER_DATE = 'UniqueAppointmentUserDate';

@Entity('appointments')
// O cancelado pelo prestador continua ocupando o horário dele, até ser liberado: ele cancelou porque não pode atender.
@Index(UNIQUE_PROVIDER_DATE, ['providerId', 'date'], {
    unique: true,
    where: '"canceled_at" IS NULL OR ("canceled_by_provider" AND NOT "slot_released")',
})
// Para o cliente, nenhum cancelado ocupa o horário.
@Index(UNIQUE_USER_DATE, ['userId', 'date'], { unique: true, where: '"canceled_at" IS NULL' })
// A agenda também busca os cancelados, que ficam fora dos índices únicos.
@Index('AppointmentProviderDate', ['providerId', 'date'])
class Appointment {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    // Nulo só se a linha do prestador foi apagada do banco. Quem exclui a conta continua aqui, mas sem a relação.
    @Column({ name: 'provider_id', type: 'uuid', nullable: true })
    providerId: string | null;

    @ManyToOne(() => User)
    @JoinColumn({ name: 'provider_id' })
    provider: User | null;

    // Como o do prestador.
    @Column({ name: 'user_id', type: 'uuid', nullable: true })
    userId: string | null;

    @ManyToOne(() => User)
    @JoinColumn({ name: 'user_id' })
    user: User | null;

    @Column('timestamp with time zone')
    date: Date;

    // Nulo enquanto o agendamento está ativo.
    @Column({ name: 'canceled_at', type: 'timestamp with time zone', nullable: true })
    canceledAt: Date | null;

    @Column({ name: 'canceled_by_provider', type: 'boolean', default: false })
    canceledByProvider: boolean;

    // Só nos cancelados pelo prestador: o horário voltou a ficar livre.
    @Column({ name: 'slot_released', type: 'boolean', default: false })
    slotReleased: boolean;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updateAt: Date;
}

export default Appointment;
