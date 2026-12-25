import {
    Entity,
    Column,
    PrimaryGeneratedColumn,
    CreateDateColumn,
    UpdateDateColumn,
    DeleteDateColumn,
    Check,
} from 'typeorm';

import { Exclude, Expose } from 'class-transformer';

@Entity('users')
@Check(
    'UserDeletedWithoutPersonalData',
    'CASE WHEN "deleted_at" IS NULL ' +
        'THEN "name" IS NOT NULL AND "email" IS NOT NULL AND "password" IS NOT NULL ' +
        'ELSE "name" IS NULL AND "email" IS NULL AND "password" IS NULL AND "avatar" IS NULL AND NOT "is_provider" END',
)
class User {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    // Nome, e-mail e senha só são nulos na conta excluída, que as consultas não devolvem (veja deletedAt): daí o tipo sem null.
    // Não use null como filtro: o TypeORM ignora a condição (veja o data-source), e where: { email: null } devolve qualquer conta.
    @Column({ nullable: true })
    name: string;

    @Column({ nullable: true })
    email: string;

    @Column({ nullable: true })
    @Exclude()
    password: string;

    @Column({ nullable: true })
    avatar: string;

    // Barbeiro: aparece na lista e recebe agendamentos. Só o comando do dono muda.
    @Column({ name: 'is_provider', type: 'boolean', default: false })
    @Expose({ name: 'is_provider' })
    isProvider: boolean;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updateAt: Date;

    // A linha da conta excluída fica, sem dados pessoais, para o histórico dos agendamentos. Com este decorador o TypeORM a
    // deixa fora de toda busca, inclusive das relações, que vêm nulas; só o update não filtra: a condição vai em cada um.
    @DeleteDateColumn({ name: 'deleted_at', type: 'timestamp with time zone' })
    @Exclude()
    deletedAt: Date | null;

    @Expose({ name: 'avatar_url'})
    get avatarUrl(): string | null {
        return this.avatar ? `${process.env.APP_API_URL?.replace(/\/+$/, '')}/files/${this.avatar}` : null;
    }
}

export default User;
